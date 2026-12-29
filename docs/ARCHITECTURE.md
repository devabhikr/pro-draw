# ProDraw Studio: Architecture & Roadmap

## 1. Architecture at a glance

```
┌──────────────────────────── React UI (components/) ────────────────────────────┐
│ TopBar · ToolOptions · LeftTools · Workspace · Properties · Layers · Timeline   │
│        (thin views: subscribe to store slices, call app/commands)               │
└───────────────▲───────────────────────────────────────────┬────────────────────┘
                │ useStore(selector)                        │ commands / tool events
┌───────────────┴──────────── stores/ (zustand/vanilla) ────▼────────────────────┐
│ documentStore (doc + patch history) · selection · view · tool · prefs · ui ·    │
│ animation   (no React imports: usable from engine, workers, tests)              │
└───────────────▲───────────────────────────────────────────┬────────────────────┘
                │ pure functions (doc → doc)                │
┌───────────────┴────────────────── engine/ (no React) ─────▼────────────────────┐
│ math · bezier (eval/split/bounds/nearest/fit) · paths (ops, primitives)         │
│ document (mutations) · history (structural patches) · selection (hit tests,     │
│ node handles, transform box) · tools (Pen, Node, Select…) · rendering · anim    │
└──────────────────────────────────────────────────────────────────────────────────┘
services/: projectService (factories, JSON validation) · storageService (IndexedDB)
           · exportService (SVG/PNG/JPG; WebM in Phase 8)
```

**Principles**

- **Engine independent of React.** Tools are plain objects with `onDown / onMove / onUp / onKeyDown`. They read and write the vanilla stores. The workspace only converts DOM events to `ToolPointer` (screen + document coordinates).
- **Immutable, normalized document.** Layers and objects live in id-keyed maps. An edit replaces only the entities it touches, so `diffDocuments` finds the changes by comparing references. Each history entry stores just those entities (before and after), never a copy of the artwork.
- **Transactions for continuous gestures.** Dragging a node calls `begin() → preview() … → commit(label)`, which makes one undo step per gesture. Colour pickers and sliders use `liveEdit`, which debounces into one step.
- **Minimal re-rendering.** Each `ObjectView` subscribes to `doc.objects[id]` only. Moving one node re-renders one `<path>` plus the overlay.

## 2. Key technical challenges and the approach for each

| Challenge | Approach |
|---|---|
| Precise Bezier editing at any zoom | Geometry stays in object-local space. The overlay draws in screen space, so handles keep a constant pixel size. Hit testing converts to local space through the inverse object matrix. |
| Accurate fill hit testing on curves | `Path2D` + `isPointInPath` / `isPointInStroke` with the object's matrix (exact for Beziers), with a geometric fallback. |
| Rotation/scale without destroying paths | Non-destructive `Transform {x, y, rotation, scaleX, scaleY}`. New paths are re-centred so rotation pivots around the shape. |
| Undo for large documents | Structural patches (changed entities only), capped at 300 steps. Brush strokes store only the dirty rectangle's before/after pixels, within a 400 MB pixel-history budget. |
| Smoothing rough paths | Schneider least-squares curve fitting (`bezier/fit.ts`) with corner preservation. Catmull-Rom auto-handles for the "Smooth" action. |
| Vector + raster in one stack | Each layer is its own element (SVG for vector, `<canvas>` for raster) stacked in the artboard, so layer order holds across both types. |
| Non-destructive reveal (Phase 6) | A "Reveal cover" layer (type `mask`) is a solid canvas (white by default) above the artwork. The Reveal tool erases it with `destination-out` and records each stroke (points, pressure, time, brush) in `layer.reveal.strokes`. The artwork is never modified. `RevealPlayer` (`engine/animation/reveal.ts`) rebuilds the cover at any timeline time by replaying the strokes through the same brush engine, incrementally while time moves forward. Stroke pixels and stroke data share one undo step. |
| Heavy image work (tracing, Phase 7) | Runs in a Web Worker (threshold → edge/contour detection → `fitCurve`). Output is ordinary editable path objects on a new layer. |
| Video export (Phase 8) | Frame-by-frame offline render → WebCodecs `VideoEncoder` → own WebM muxer, so timing is exact however slow rendering is. MediaRecorder (`captureStream` + `requestFrame`, real-time paced) is the fallback. The encoder interface lets FFmpeg.wasm (MP4) be added later. |
| Real brush look (p5.brush, optional) | Own "Real brush" button, `theme.realBrush` (off by default). `services/realBrush.ts` paints each shape's line and colour once with p5.brush's standalone WebGL2 build (bundled, lazy-loaded) into small WebP pictures; `engine/animation/realBrushArt.ts` keeps them, and the draw animation shows them through the same reveal masks (line dash, brush path, wipe, fade). Markup uses `rbart:N` tokens: blob URLs in the live view, data URLs in export/video. A shape without a picture yet is drawn the normal way. |

## 3. Data model (`src/types/document.ts`)

```ts
ProjectDocument { format:'prodraw', version:1, id, name, canvas:{width,height,background,transparent},
                  layers: Record<Id, Layer>, layerOrder: Id[] /*bottom→top*/,
                  objects: Record<Id, SceneObject>, timeline:{duration,fps,tracks} }

Layer       { id, name, type:'vector'|'raster'|'background'|'reference'|'mask'|'animation'|'group',
              visible, locked, opacity, blendMode, objectIds: Id[], parentId, assetId?, maskTargets? }

PathObject  { id, kind:'path', name, layerId, visible, locked, opacity,
              transform:{x,y,rotation,scaleX,scaleY},
              geometry:{ anchors: Anchor[], closed: boolean },
              fill: Paint, stroke:{paint,width,cap,join,dash}, fillRule }

Anchor      { id, x, y, hin: Vec2|null, hout: Vec2|null /*offsets*/, type:'corner'|'smooth'|'symmetric' }

Paint       none | solid{color} | linear{stops,x1,y1,x2,y2} | radial{stops,cx,cy,r} | pattern{assetId,…}

AnimationTrack { id, targetId, property:'x'|'y'|'scaleX'|'scaleY'|'rotation'|'opacity'|'reveal', keyframes[] }
```

Every shape (pen path, rectangle, ellipse, star) is an independent `PathObject` with its own geometry, fill and stroke. A cartoon face is seven objects, not one flattened image. Raster pixels and imported images will live in the IndexedDB `assets` store, referenced by `assetId`, so the project JSON stays small.

## 4. How SVG and Canvas work together

- **Artboard** = an absolutely positioned `div` at `translate(pan)` with size `canvas × zoom`. Each layer renders inside it:
  - vector layer → `<svg viewBox="0 0 W H">` (crisp at any zoom, since the SVG is re-rasterized at its displayed size)
  - raster / mask layer (Phase 5–6) → `<canvas width=W height=H>` scaled by CSS. Pixels stay in document resolution, so zoom never changes painting accuracy.
- **Overlay** = one screen-space SVG above everything for selection, nodes, handles and previews.
- **Export** uses the same data. SVG is serialized directly (`documentToSvg`). PNG/JPG rasterize that SVG on a canvas at any scale. Raster layers will be drawn into the same export canvas in z-order.
- **Coordinates:** `screen = doc × zoom + pan`; `local = inverse(objectMatrix) × doc`.

## 5. Folder structure

```
src/
  app/            App.tsx (layout), commands.ts (all editor actions)
  components/     Toolbar/ LeftTools/ CanvasWorkspace/ RightPanel/ LayerPanel/ Timeline/ dialogs/ common/
  engine/
    math/         vec, matrix
    bezier/       cubic (eval, split, bounds, nearest), fit (Schneider)
    paths/        pathOps (insert/delete/convert/close/open/smooth/simplify), primitives
    document/     pure mutations (objects, layers, z-order)
    history/      structural patches
    selection/    hit testing, node handles, transform box
    rendering/    paint → SVG, document → SVG
    tools/        Pen, Node, Select/Move, Shape, Fill, Gradient, Eyedropper, Hand, registry
    raster/       painting-layer surfaces, flood fill
    brushes/      stamp brush engine (stroke buffer, presets, pressure)
    animation/    rAF playback clock
  stores/         document, selection, view, tool, prefs, ui, animation, cursor (+ React hooks)
  services/       projectService, storageService (IndexedDB), exportService
  hooks/          useShortcuts
  types/          document model
  styles/         global.css (dark theme tokens)
e2e/              Playwright smoke test
docs/             this file
```

## 6. Phased plan and status

| Phase | Scope | Status |
|---|---|---|
| 1 Foundation & UI | Vite/React/TS, editor layout, toolbar, tool selection, workspace with zoom/pan/rulers/grid, collapsible + resizable panels, dialogs, shortcuts, toasts | **Done** |
| 2 Vector engine | Pen tool (corner/smooth, Alt-break, Shift-constrain, close, continue path), anchors/handles (corner, smooth, symmetric), node editing (move, marquee, insert, delete, convert, bend segment), select/move/scale/rotate, auto-smooth, simplify | **Done** |
| 3 Fill engine | Solid/linear/radial fills, stroke settings, fill tool, gradient tool, eyedropper (**already working**). Remaining: on-canvas gradient stop editing, pattern/texture/image fills, text tool, swatches/colour history | Partly done |
| 4 Layers | Add/rename/duplicate/delete/hide/lock/reorder (drag & drop)/opacity, painting layers, merge down, clear, move shapes between layers. Remaining: groups | Mostly done |
| 5 Painting | Painting layers on canvas; pencil, brush, soft, marker, airbrush, eraser; pen pressure, smoothing, `[`/`]` sizing; boundary-aware paint bucket; dirty-rect pixel undo; pixels persisted as PNG assets | **Done** |
| 6 Reveal animation | Reveal cover layer (any colour), Reveal tool (R) with size/hardness/strength/smoothing/pressure and see-through, stroke recording with real timing, deterministic replay on play/scrub, speed and max-pause controls, stroke blocks on the timeline, fit timeline, reset, persistence. `renderComposite({ time })` renders covers at a given time for video export | **Done** |
| 7 Image tracing | Import PNG/JPG/WebP/GIF/SVG (button or drop) as a fitted reference layer. Trace dialog with live preview: shapes (threshold, up to 6 colour levels) or edges mode, speck removal, smoothing, detail, corner angle, invert, colours from the image or a single colour, outlines only. Runs in a Web Worker (`engine/trace`): boundary following → staircase smoothing → corner detection → Schneider fitting. Holes become compound paths (`PathGeometry.holes`, even-odd). Output is editable paths on a new vector layer, in one undo step. SVG files are rasterized on import (direct SVG path import is a later item) | **Done** |
| 7b Auto draw & colour | `layer.drawAnim` on a vector layer: each shape's outline draws itself (SVG `pathLength` + dash), then the shape is coloured in: brush strokes (a back-and-forth scribble path used as a mask, revealed by its dash), a left-to-right sweep clip, or a fade. By default an on-screen palette lists the colours, and a paintbrush icon travels to the palette, dips into the colour, then paints the shape. A pencil icon draws the lines. Both are toggles, with no hand. All lines first or shape by shape. Order presets (top→bottom, left→right, biggest/smallest first, layer order) plus manual reordering and per-shape timing overrides. Timing comes from the outline length and line speed, clamped. Optional pencil tip, no hand. One markup generator (`drawLayerMarkup`) feeds the live view and `documentToSvg`/`renderComposite({ time })`, so preview equals export. Trace dialog turns it on by default and has a Colours mode (k-means palette, majority filter, one shape per colour region) | **Done** |
| 7c Cartoon trace & drawing order | Default trace mode for clean pictures with dark outlines (`engine/trace/cartoon.ts`): ink = brightest channel below a threshold; Zhang-Suen thinning → skeleton chains between end points and junctions → short spurs cut, chains that continue each other through a junction joined → smoothed, Schneider-fitted open (or closed) strokes with the measured ink width. Ink much thicker than a line (pupils) becomes a fill. Areas between lines: k-means palette from flat pixels only, 4-connected components, specks and slivers (no 3 px core) merged, every area grown to the middle of the lines (no gaps), holes filled and stacked big → small. Output: a Lines layer above a Colours layer; the Colours layer has `drawAnim.colourOnly` and `startAfter` = the Lines layer, so colours start when lines end whatever the timing. Order presets gain `smart` (`smartOrder`: biggest outline first, then each shape's contained parts depth-first, in reading order). Manual order: drag rows in the panel's order list, or "Click shapes in order" (`uiStore.orderPick`, handled in `Workspace` before tools); numbers drawn by the overlay | **Done** |
| 8 Timeline & export | **Video export done:** Export → Video (or the timeline's Export video button). It renders every frame offline at exact times with `renderComposite({ time })` (the same renderer as the preview), encodes with WebCodecs VP9/VP8 into a built-in WebM muxer (`services/video/webmMuxer.ts`, no dependencies), and offers 720p/1080p/4K, 24/30/60 fps, quality, progress, cancel and errors. Success is reported only after the file exists. A MediaRecorder fallback is paced in real time. `VideoEncoderBackend` is the hook for FFmpeg.wasm/MP4. **Keyframes done:** Add keyframe keys a shape's position, scale, rotation and opacity at the playhead. After that, editing an animated shape at any time writes a keyframe there (auto-key). Easing per segment: ease in-out, in, out, linear or hold. Diamonds on the timeline can be clicked or dragged to retime, and Delete key removes one. Animated shapes' own transform is synced to the playhead outside history (`engine/animation/keyframes.ts`), so tools, hit testing and export need no special cases | **Done** |
| 9 Hardening | Performance passes, large-doc tests, cross-browser checks | Ongoing |

## Talking picture

`story.talk` turns the story voice-over into a picture that talks while it is made.

- **Time:** `drawAnim.ts` puts each line right after its step (`DrawItem.say`; a "ticklish" line while the part is coloured) and the next step waits. The first line waits for the face to pop up (`faceAt`).
- **Moves:** each line has a `move` (jump, spin, faint…; none: `talk.ts` goes through a few that fit the feeling). `pose` gives the shape of a move from the time alone; `talkMove` keeps it on the page. `talkSounds` adds the boings.
- **Wrong-colour joke:** `story.talk.joke` names one shape and a wrong colour from its box; its line is kept in `story.lines` under `jokeKey(id)`. The schedule reuses the silly paint of `theme/silly.ts`, which waits until the line is said. `storySteps` lists it as a step of its own (`joke: true`), so voices, clips and the dialogs treat it like any other line. `planJoke` picks a part, a colour and a ready-made line when the AI gave none.
- **Pen talks back:** lines with `by: 'pen'` are said by the pen, or by the brush while colouring. They are kept in `story.lines` under `PEN_START` (hello, before the first shape) and `penKey(id)` (`id`: a shape or a `jokeKey`), and have their own voice (`talk.penVoice`, never "cute"). The schedule puts them right after the line they answer (`DrawItem.reply`, `jokeReply`, `intro`). `story/friend.ts` says when and where the pen is on the page, `theme/friend.ts` draws it as a little person, above the tools. With no answers from the AI, `penLines.ts` has ready-made ones.
- **Voices:** `makeVoices` (`app/storyCommands.ts`) makes one line at a time in `services/story/voice.worker.ts`, so the page never freezes. It goes on while the dialog is closed (`uiStore.voices` holds how far it is) and keeps each voice as soon as it is ready. Kokoro's half-size model sometimes gives silence for a sentence; `firstSound` says it again at a slightly different speed.
- **Face place and size:** `facePlan` shrinks eyes that would cover the lines around them; `StickerEditor.tsx` (in the Talking and Stickers dialogs) moves and resizes any moving sticker.
- **Look:** `engine/story/talk.ts` works out the face (eyes follow the pen, the mouth opens with the voice's loudness `audio.env`) and one matrix for the whole picture (lean, stretch, squash around its foot) from the time alone. The matrix goes through the shape-moves code, so preview and export match.
- **Story:** `talkPrompt.ts` joins shapes into at most 12 numbered steps, writes the prompt and reads the pasted answer; `talkPicture.ts` draws the numbered picture. The app calls no AI. The steps are saved in the project, so an answer still fits after a reload.

## 3D pop-up ending

`theme.popupFx` (Theme → Fun): when the picture is done it puffs up like a balloon toy, lifts off the page, tilts and jumps.

- `engine/theme/popup.ts` is pure: which shapes are the toy (not a sky as big as the page), how it moves at a time, and the height map. Each coloured part is blown up like a soap film; small parts lie on top of big ones.
- `services/popup3d.ts` draws it with three.js, which is loaded only when the option is on. `preparePopup` makes the skin (a picture of the finished drawing) and the heights once per picture; a `PopupStage` draws any moment on a see-through canvas as big as the page. The editor (`PopupView`) and the video export (`renderComposite({ popup })`) each have their own stage.
- While the toy is up, `popupRest` gives the document without its shapes for the flat picture. If the toy is not ready or WebGL is missing, the flat picture simply stays.
- `popupStart` in `fun.ts` puts it after the end cards, the happy dance and the written name; the other end effects start at its jump.
- Stickers on the picture (eyes, mouth) are painted on the toy and stand still.

## Letter videos

A number, a letter or three shapes become a picture that gets coloured and talks. It is a studio of its own (the "अ" button in the top bar or in New), loaded only when it is opened, and it never touches the open project.

- `src/engine/letters/`: no React. `types.ts` holds the settings (`LetterVideo`), `video.ts` the ready sets and every change to them, `film.ts` turns the settings into a plan (`planFilm`: when each line is drawn, coloured and said), and `draw.ts` draws any moment of that plan. The preview and the exported file use the same plan and the same drawing.
- `pictures/*.ts`: the pictures as lines (1080 wide page). To add one, give it its lines (`glyph` for the letter, `parts` for the picture), eyes, mouth and words. The consonants (`vyanjan.ts`, क to ज्ञ in three sets of 12) are kept as simple drawings on a 0–1000 grid and go through `readOwnPicture`, like "Add your own"; their `glyph` came from `letterLines`. ङ and ञ have no word, so they are only written (`sign`).
- "Things to draw" (`pictures/things.ts`, kind `steps`): a part's `n` is its step, and every step has a name on the page and a line (`step1` to `step5`). `PicturePage.steps` says when each step is on. A dashed line shows first, then the pencil goes over it in blue. Only the first thing is ticked at the start (one thing = one short video); a video with one thing ends with all its steps on one page (`stepSheet`). Test: `e2e/letters-things-smoke.cjs`.
- Voices: `public/letters/voice/*.mp3` with their words and loudness in `readyVoices.json`. A line uses your own sound first, then the ready one if its words are unchanged, then the one made in the browser for exactly these words and voice (`voiceKey`). A line without a sound gets a guessed length.
- `src/services/letters/`: sound mix (live and for export), export, fonts, and making missing voices.
- `src/stores/lettersStore.ts`: undo, and one saved copy per set in the browser (`letters:<set>` in the `assets` store).
- Tests: `src/engine/letters/letters.test.ts` and `e2e/letters-smoke.cjs` (`PHONE=1` for a phone).
- One voice file for the whole video (`LettersVoiceFile.tsx`): the panel (`dialogs/VoiceFilePanel.tsx`) and the cutting (`services/story/voiceFile.ts`) are the same as in Story. `findLineStarts` picks the pauses between lines by their length and by how long each line's talking should be. Each piece is kept as `full` on its line; the switch is `fullVoice` here, and in Story the piece waits in the line's `spare` while it is off. Tests: `e2e/letters-voice-file-smoke.cjs`, `e2e/voice-file-smoke.cjs`.
- "Add your own" (`AddOwn.tsx`): `ownPrompt.ts` writes the prompt for an AI chat, `own.ts` turns its answer into a `LetterPicture`. The AI only gives coloured parts and the places of the face; the app works out the drawing order, which line flies where, and (for `stay`) which edges the number already draws. The lines of a letter come from the ready pictures or from the font (`glyph.ts`: thin the letter to its middle line). Own pictures have ids that start with `own-`, are kept in the `letters:own` asset, and are packed into every saved video that uses them (`videoJson`). Test: `e2e/letters-own-smoke.cjs`.
