# ProDraw Studio

A browser-based vector illustration, painting and reveal-animation editor (React + TypeScript + Vite, SVG vector engine, IndexedDB storage).

**Current build:** Phases 1–2 (editor UI, Bezier vector engine), 4–5 (painting layers, brushes) 6 (reveal animation) and 7 (image import + auto-tracing) are complete. See [docs/ARCHITECTURE.md](docs/ARCHITECTURE.md) for the architecture, data model and roadmap.

## Run

```bash
npm install
npm run dev        # http://localhost:5173
npm test           # engine unit tests (vitest)
npm run build      # type-check + production build
# browser smoke test (Playwright must be installed):
npx vite preview --port 4173 & node e2e/editor-smoke.cjs && node e2e/paint-smoke.cjs && node e2e/reveal-smoke.cjs && node e2e/trace-smoke.cjs && node e2e/drawanim-smoke.cjs && node e2e/cartoon-smoke.cjs && node e2e/video-smoke.cjs && node e2e/keyframe-smoke.cjs
```

## Use it on a phone

The app works in phone browsers (Chrome on Android, Safari on iPhone):

- **One finger** draws with the current tool. **Two fingers** pinch to zoom and drag to move around. A pinch never leaves a stray mark.
- Tools sit in a bar at the bottom (swipe it sideways for more). The top bars also scroll sideways.
- **Layers** (top right of the canvas) opens the properties and layers panel as a sheet. **Hide timeline** gives the canvas more room.
- **Add to Home screen** installs it like an app (it also opens offline after the first visit).
- Video export works where the browser has WebCodecs: Chrome on Android, Safari on iPhone (iOS 16.4 or newer). The video is saved to Downloads (Android) or Files (iPhone).

Every push to `main` builds the app and publishes it to GitHub Pages (`.github/workflows/deploy.yml`, `gh-pages` branch). Phone test: `node e2e/mobile-smoke.cjs`.

## What works now

- **Draw with AI (New → Draw with AI):** copy a prompt into a free AI chat (Claude, Gemini, ChatGPT…), paste its JSON answer back, and the drawing opens ready to play: lines with the hand and marker, then colours. Small AI mistakes are fixed on import. Steps and prompt: [docs/AI-PROMPT.md](docs/AI-PROMPT.md). Test: `node e2e/ai-smoke.cjs`.
- **Pen tool (P):** click for corners, drag for curves (symmetric handles), Alt-drag to break handles, Shift to constrain to 45°. Click the first point to close a shape, Enter/Esc to finish an open path, Backspace to remove the last point. Click the endpoint of a selected open path to continue it.
- **Node tool (A):** select nodes (click, Shift-click, marquee), drag nodes or handles, Alt-drag to break a handle, drag a curve segment to bend it, double-click a curve to add a node, double-click a node to toggle corner/smooth, Delete removes nodes, arrow keys nudge. Corner / smooth / symmetric conversion. Close and open paths. Auto-smooth. Simplify with an adjustable strength.
- **Select (V) / Move (M):** click, Shift-click, marquee, drag to move, Alt-drag to duplicate, scale handles (Shift keeps proportions, Alt scales from the centre), rotate handle (Shift snaps to 15°). Numeric X/Y/W/H/rotation, flip, opacity.
- **Shapes (U):** rectangle (with corner radius), ellipse, polygon, star, line. All are editable Bezier paths.
- **Fill (K):** fills exactly the clicked closed shape and nothing else. Alt-click applies the stroke colour. Clicking empty canvas fills the background.
- **Gradient (G):** drag across a shape for a linear gradient, Alt-drag for radial. Stops and angle are editable in the Fill panel.
- **Eyedropper (I):** picks the fill and stroke of a shape.
- **Hand (H) / Space-drag / scroll:** pan. Ctrl+scroll or pinch zooms at the cursor. Use +/−, Ctrl+0 (fit) and Ctrl+1 (100%).
- **Layers:** add, rename (double-click), duplicate, delete, hide, lock, reorder (drag & drop or arrows), opacity, and a per-layer object list with per-object hide/lock.
- **Layer groups:** the folder button puts the active layer in a new group. Drag layers onto the lower half of a group row (or next to a layer in it) to add them, and drag them out to remove them. Hiding, locking or fading a group applies to all its layers. Groups collapse, move, duplicate and delete as one block, and Ungroup keeps the layers.
- **Painting (N / B / E):** pencil, brush, soft, marker and airbrush presets, plus an eraser. Each has its own size, opacity, hardness, flow, smoothing and pen-pressure settings, and `[`/`]` resize the brush. Painting happens on painting layers, and one is created automatically if needed, so vector shapes are never flattened.
- **Paint bucket:** on a painting layer, the Fill tool fills an area bounded by the lines on all visible layers (vector outlines included), with tolerance and edge-expand settings.
- **Reveal animation (R):** the Reveal tool adds a white "Reveal cover" layer on top (or use the layer panel button) and brushes it away to uncover the artwork, which is never modified. Every stroke is recorded with its real timing and pressure. Press Play or scrub the timeline to watch the reveal replay stroke by stroke. Set the cover colour, playback speed and the longest pause kept between strokes; strokes appear as blocks on the cover's timeline lane. "See through" shows the artwork faintly while you work; Undo removes a stroke's pixels and recording together; Reset clears the recording.
- **Image import & auto-trace:** drop a PNG, JPG, WebP, GIF or SVG on the canvas (or use the image button in the top bar) to add it as a reference layer. "Trace image…" (Layers panel or top bar) turns it into editable vector shapes with a live preview: Cartoon mode (the default: black outlines become smooth pen lines on a "Lines" layer, and the areas between them become colour shapes on a "Colours" layer below; lines draw first, then colours), Colours mode (one shape per colour area), Line art or Edges mode, threshold, grey levels, speck removal, smoothing, detail, corner angle, invert, colours from the image or one colour, and outlines only. Shapes with holes stay single compound shapes. Tracing runs in a background worker.
- **Auto draw & colour (for "how to draw" videos):** trace a picture with "Animate" ticked (it is by default), or click "Animate drawing" on any vector layer, then press Play. Every line draws itself, then each shape is coloured in, one by one. In the right panel you can pick the order (Smart: the big outline first, then the details inside it; top to bottom, left to right, biggest first…), or set it yourself: drag shapes in the order list, or press "Click shapes in order" and click them on the canvas one by one (numbers on the shapes show the order), all lines first or one shape at a time, line speed, colouring time, pauses, line colour and width, and how shapes are coloured: brush strokes, sweep or fade. By default a pencil draws the lines, a colour palette appears, and a paintbrush goes to the palette to pick each colour before painting the shape. Each of these can be turned off. There is no hand anywhere. Select a shape (or click its block on the timeline) to move it earlier or later or to set its own timing. Shapes stay fully editable.
- **Keyframes:** select shapes and click "Add keyframe" on the timeline. Then move the playhead and move, scale, rotate or fade the shape, and the change becomes a keyframe automatically. Pick the easing for each keyframe, drag diamonds on the timeline to retime them, and use "Delete key" to remove one.
- **Video export:** Export → Video, or "Export video" on the timeline. Saves an MP4 (H.264, plays on phones, YouTube and video editors) or a WebM (VP9) at 720p, 1080p or 4K and 24, 30 or 60 fps, with a progress bar and Cancel. MP4 is the default when the browser can encode H.264. Otherwise that option is shown as not supported and WebM is used. Every frame is rendered at its exact time, so the video plays smoothly even on a slow computer.
- **Undo/redo** for every edit (patch-based), autosave to IndexedDB, and an open/import/delete project dialog.
- **Save a copy:** work lives only in the browser, so the Save button (and a reminder above the picture) offers a project file for your downloads. Open → Import project file brings it back; if that project is still in the browser and differs, both are kept.
- **Export:** PNG/JPG (0.5× to 4×, optional transparency), SVG (stays vector), and the project JSON file.
- **Timeline:** play/pause/stop, frame stepping, scrubbing, 24/30/60 fps, duration, speed, loop, fit to animation, and blocks/diamonds for every animated thing.

- **Text (T):** click where the text should start, type, then pick font, size, colour, bold, italic and centred lines. Letters become ordinary editable shapes (with holes for letters like "o"), so they can be recoloured, node-edited, keyframed and drawn in a draw & colour video.
- **Pattern fills:** in the Fill panel choose Pattern, then dots, stripes, checks, grid, zigzag, stars, hearts or waves, with pattern and background colours, size and angle. Patterns stay vector in SVG export.

- **Texture fills:** paper, crayon, canvas, watercolour and chalk grain over any colour, with grain size and strength. They are drawn with SVG noise, so they stay sharp at any size and in SVG export.
- **Picture fills:** choose "Picture…" in the Fill panel to put an image inside a shape: fill the shape, fit inside it, or repeat, with zoom. The picture is stored in the project (downscaled to 1024 px).
