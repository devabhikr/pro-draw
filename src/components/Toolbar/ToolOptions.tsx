/** Context bar with options for the active tool. */
import { useDocument, usePrefs, useSelection, useTool } from '@/stores/hooks';
import { isRevealCover } from '@/engine/animation/reveal';
import { colorOfPaint, finishOf, finishPaint, toolStore, type FillFinish } from '@/stores/toolStore';
import { isShiny, SHINY } from '@/engine/rendering/shinyTextures';
import { ShinyChips } from '../common/ShinyChips';
import { PATTERN_NAMES, TEXTURE_NAMES, textureLabel } from '@/engine/rendering/paint';
import { prefsStore } from '@/stores/prefsStore';
import { TOOLS } from '@/engine/tools/registry';
import { finishPath } from '@/engine/tools/PenTool';
import type { ShapeKind } from '@/engine/paths/primitives';
import type { BrushKind } from '@/engine/brushes/brushEngine';
import { NumberField } from '../common/Fields';
import { IconButton } from '../common/Fields';
import * as cmd from '@/app/commands';
import * as steps from '@/app/steps';
import * as picture from '@/engine/tools/PictureTool';
import { documentStore } from '@/stores/documentStore';
import { useRef } from 'react';

function ShapeOptions() {
  const shape = useTool((s) => s.shape);
  const set = (patch: Partial<typeof shape>) => toolStore.setState({ shape: { ...toolStore.getState().shape, ...patch } });
  const kinds: { value: ShapeKind; label: string }[] = [
    { value: 'rectangle', label: 'Rectangle' },
    { value: 'ellipse', label: 'Ellipse' },
    { value: 'polygon', label: 'Polygon' },
    { value: 'star', label: 'Star' },
    { value: 'line', label: 'Line' },
  ];
  return (
    <>
      <div className="seg">
        {kinds.map((k) => (
          <button key={k.value} type="button" className={shape.kind === k.value ? 'active' : ''} onClick={() => set({ kind: k.value })}>
            {k.label}
          </button>
        ))}
      </div>
      {shape.kind === 'rectangle' && <NumberField label="Radius" value={shape.cornerRadius} min={0} onChange={(v) => set({ cornerRadius: v })} />}
      {(shape.kind === 'polygon' || shape.kind === 'star') && <NumberField label={shape.kind === 'star' ? 'Points' : 'Sides'} value={shape.sides} min={3} max={64} step={1} precision={0} onChange={(v) => set({ sides: Math.round(v) })} />}
      {shape.kind === 'star' && <NumberField label="Inner %" value={Math.round(shape.innerRatio * 100)} min={5} max={95} precision={0} onChange={(v) => set({ innerRatio: v / 100 })} />}
    </>
  );
}

function BrushOptions({ tool }: { tool: 'pencil' | 'brush' | 'eraser' }) {
  const b = useTool((s) => s.brushes[tool]);
  const set = (patch: Partial<typeof b>) => toolStore.getState().setBrush(tool, patch);
  const presets: { value: BrushKind; label: string }[] = [
    { value: 'brush', label: 'Brush' },
    { value: 'soft', label: 'Soft' },
    { value: 'marker', label: 'Marker' },
    { value: 'airbrush', label: 'Airbrush' },
  ];
  return (
    <>
      {tool === 'brush' && (
        <div className="seg">
          {presets.map((k) => (
            <button key={k.value} type="button" className={b.kind === k.value ? 'active' : ''} onClick={() => set({ kind: k.value })}>
              {k.label}
            </button>
          ))}
        </div>
      )}
      <NumberField label="Size" value={b.size} min={1} max={500} precision={1} suffix="px" onChange={(v) => set({ size: v })} />
      <NumberField label="Opacity" value={Math.round(b.opacity * 100)} min={1} max={100} precision={0} suffix="%" onChange={(v) => set({ opacity: v / 100 })} />
      <NumberField label="Hardness" value={Math.round(b.hardness * 100)} min={0} max={100} precision={0} suffix="%" onChange={(v) => set({ hardness: v / 100 })} />
      <NumberField label="Flow" value={Math.round(b.flow * 100)} min={1} max={100} precision={0} suffix="%" onChange={(v) => set({ flow: v / 100 })} />
      <NumberField label="Smooth" value={Math.round(b.smoothing * 100)} min={0} max={100} precision={0} suffix="%" onChange={(v) => set({ smoothing: v / 100 })} />
      <button type="button" className={`chip ${b.pressureSize ? 'active' : ''}`} title="Pen pressure controls size" onClick={() => set({ pressureSize: !b.pressureSize })}>
        Pressure
      </button>
    </>
  );
}

function RevealOptions() {
  const b = useTool((s) => s.revealBrush);
  const ghost = useTool((s) => s.revealGhost);
  const activeId = useSelection((s) => s.activeLayerId);
  const cover = useDocument((s) => {
    const l = s.doc.layers[activeId];
    if (isRevealCover(l)) return l;
    const id = [...s.doc.layerOrder].reverse().find((lid) => isRevealCover(s.doc.layers[lid]));
    return id ? s.doc.layers[id] : null;
  });
  const set = (patch: Partial<typeof b>) => toolStore.getState().setRevealBrush(patch);
  const r = cover?.reveal;
  return (
    <>
      <NumberField label="Size" value={b.size} min={1} max={500} precision={1} suffix="px" onChange={(v) => set({ size: v })} />
      <NumberField label="Hardness" value={Math.round(b.hardness * 100)} min={0} max={100} precision={0} suffix="%" onChange={(v) => set({ hardness: v / 100 })} />
      <NumberField label="Strength" value={Math.round(b.opacity * 100)} min={1} max={100} precision={0} suffix="%" onChange={(v) => set({ opacity: v / 100 })} title="How much each pass removes the cover" />
      <NumberField label="Smooth" value={Math.round(b.smoothing * 100)} min={0} max={100} precision={0} suffix="%" onChange={(v) => set({ smoothing: v / 100 })} />
      <button type="button" className={`chip ${b.pressureSize ? 'active' : ''}`} title="Pen pressure controls size" onClick={() => set({ pressureSize: !b.pressureSize })}>
        Pressure
      </button>
      <button type="button" className={`chip ${ghost ? 'active' : ''}`} title="Show the artwork faintly through the cover while using this tool" onClick={() => toolStore.setState({ revealGhost: !ghost })}>
        See through
      </button>
      {cover && r ? (
        <>
          <span className="tool-sep-v" />
          <label className="field color-field" title="Cover colour">
            <span>Cover</span>
            <input type="color" value={r.coverColor} onChange={(e) => cmd.setRevealCoverColor(cover.id, e.target.value)} />
          </label>
          <NumberField label="Speed" value={r.speed} min={0.1} max={10} step={0.1} precision={1} suffix="×" onChange={(v) => cmd.setRevealTiming(cover.id, { speed: v })} title="Playback speed of the recorded strokes" />
          <NumberField label="Max pause" value={r.maxGap} min={0} max={5} step={0.1} precision={1} suffix="s" onChange={(v) => cmd.setRevealTiming(cover.id, { maxGap: v })} title="Longest pause kept between strokes" />
          <span className="muted small">{r.strokes.length} stroke{r.strokes.length === 1 ? '' : 's'}</span>
          <button type="button" className="btn small" onClick={cmd.fitTimelineToAnimation} title="Set the timeline duration to the length of the reveal">
            Fit timeline
          </button>
          <button type="button" className="btn small" disabled={!r.strokes.length} onClick={() => cmd.resetReveal(cover.id)} title="Delete all recorded strokes and restore the cover (undoable)">
            Reset
          </button>
        </>
      ) : (
        <button type="button" className="btn small" onClick={cmd.addRevealCover}>
          Add reveal cover
        </button>
      )}
    </>
  );
}

/** Bright, kid-friendly colours for tap-to-colour. */
export const KID_PALETTE = ['#e53935', '#fb8c00', '#fdd835', '#7cb342', '#2e7d32', '#29b6f6', '#1e63d6', '#8e44ad', '#f06292', '#8d5524', '#f5c9a0', '#9e9e9e', '#212121', '#ffffff'];

const FINISHES: { value: FillFinish; label: string }[] = [
  { value: 'plain', label: 'Plain' },
  ...TEXTURE_NAMES.map((n) => ({ value: n as FillFinish, label: textureLabel(n) })),
  ...PATTERN_NAMES.map((n) => ({ value: n as FillFinish, label: n[0].toUpperCase() + n.slice(1) })),
];

/** Fill tool: pick a colour and a finish, then tap shapes to colour them. */
function FillOptions() {
  const fill = useTool((s) => s.fill);
  const color = colorOfPaint(fill, '#e53935');
  const finish = finishOf(fill);
  const set = (c: string, f: FillFinish) => toolStore.setState({ fill: finishPaint(c, f) });
  // Rainbow and Holographic have their own colours, so picking a colour goes back to plain.
  const setColour = (c: string) => set(c, isShiny(finish) && SHINY[finish].fixed ? 'plain' : finish);
  return (
    <>
      <div className="kid-palette" role="radiogroup" aria-label="Colour">
        {KID_PALETTE.map((c) => (
          <button
            key={c}
            type="button"
            role="radio"
            aria-checked={fill.kind !== 'none' && color.toLowerCase() === c}
            aria-label={`Colour ${c}`}
            className={`kid-swatch ${fill.kind !== 'none' && color.toLowerCase() === c ? 'active' : ''}`}
            style={{ background: c }}
            onClick={() => setColour(c)}
          />
        ))}
        <label className="kid-swatch custom" title="Any colour">
          <input type="color" value={color} aria-label="Any colour" onChange={(e) => setColour(e.target.value)} />
        </label>
      </div>
      <span className="tool-sep-v" />
      <ShinyChips value={finish} onPick={(n) => set(SHINY[n].color, n)} />
      <span className="tool-sep-v" />
      <div className="seg finish-seg" aria-label="Finish">
        {FINISHES.map((f) => (
          <button key={f.value} type="button" className={finish === f.value ? 'active' : ''} onClick={() => set(color, f.value)}>
            {f.label}
          </button>
        ))}
      </div>
    </>
  );
}

/** Steps tool: load a sketch, draw the lines one step at a time, then tap the parts to colour them in order. */
function StepsOptions() {
  const st = useTool((s) => s.steps);
  const fileInput = useRef<HTMLInputElement>(null);
  const counts = useDocument((s) => {
    const { lines, colours } = steps.stepLayers(s.doc);
    return `${lines ? s.doc.layers[lines].objectIds.length : 0}/${colours ? s.doc.layers[colours].objectIds.length : 0}`;
  });
  const [nLines, nColours] = counts.split('/').map(Number);
  const speed = useDocument((s) => steps.stepsSpeed(s.doc));
  const sketch = useDocument((s) => {
    const ids = steps.sketchLayerIds(s.doc);
    return ids.length ? (ids.some((id) => s.doc.layers[id].visible) ? 'shown' : 'hidden') : 'none';
  });
  const set = (patch: Partial<typeof st>) => toolStore.setState({ steps: { ...toolStore.getState().steps, ...patch } });
  const setMode = (mode: 'draw' | 'colour') => {
    steps.stopPlayback();
    set({ mode });
    steps.focusStepsLayer(mode);
  };
  return (
    <>
      <input
        ref={fileInput}
        type="file"
        accept="image/*"
        hidden
        data-testid="sketch-input"
        onChange={(e) => {
          const f = e.target.files?.[0];
          if (f) void steps.loadSketch(f);
          e.target.value = '';
        }}
      />
      <button type="button" className="btn small" title="Load a picture to draw over. It does not show in the video." onClick={() => fileInput.current?.click()}>
        {sketch === 'none' ? 'Load sketch' : 'New sketch'}
      </button>
      {sketch !== 'none' && (
        <button type="button" className={`chip ${sketch === 'shown' ? 'active' : ''}`} title="Show or hide the sketch while you draw" onClick={() => steps.setSketchVisible(sketch !== 'shown')}>
          Sketch
        </button>
      )}
      {sketch !== 'none' && (
        <button type="button" className="btn small" title="Make the sketch bigger or smaller, or move it" onClick={() => picture.editPicture(steps.sketchLayerIds(documentStore.getState().doc).at(-1)!)}>
          Resize sketch
        </button>
      )}
      <span className="tool-sep-v" />
      <div className="seg steps-mode" role="radiogroup" aria-label="Steps mode">
        <button type="button" role="radio" aria-checked={st.mode === 'draw'} className={st.mode === 'draw' ? 'active' : ''} onClick={() => setMode('draw')}>
          1 Draw lines
        </button>
        <button type="button" role="radio" aria-checked={st.mode === 'colour'} className={st.mode === 'colour' ? 'active' : ''} onClick={() => setMode('colour')}>
          2 Colour
        </button>
      </div>
      {st.mode === 'draw' ? (
        <>
          <button type="button" className={`chip ${st.snap !== false ? 'active' : ''}`} data-testid="steps-snap" aria-pressed={st.snap !== false} title="Smart tracing: your line snaps onto the picture's line under it, and an almost straight line becomes straight" onClick={() => set({ snap: st.snap === false })}>
            Snap
          </button>
          <NumberField label="Line" value={st.lineWidth} min={1} max={60} precision={0} suffix="px" onChange={(v) => set({ lineWidth: v })} title="Thickness of the next lines" />
          <label className="field color-field" title="Colour of the next lines">
            <input type="color" value={st.lineColor} aria-label="Line colour" onChange={(e) => set({ lineColor: e.target.value })} />
          </label>
          <span className="muted small" data-testid="steps-count">
            {nLines} step{nLines === 1 ? '' : 's'}
          </span>
        </>
      ) : (
        <>
          <FillOptions />
          <span className="muted small" data-testid="colours-count">
            {nColours} colour{nColours === 1 ? '' : 's'}
          </span>
        </>
      )}
      <button type="button" className="btn small" title="Take back the last step (Ctrl+Z)" onClick={cmd.undo}>
        Undo
      </button>
      <span className="tool-sep-v" />
      <NumberField label="Speed" value={speed} min={0.25} max={4} step={0.25} precision={2} suffix="×" onChange={(v) => steps.setStepsSpeed(v)} title="How fast the steps are drawn and coloured in the video" />
      <button type="button" className="btn small primary" disabled={!nLines} title="Play the steps from the start" onClick={steps.playSteps}>
        ▶ Play
      </button>
    </>
  );
}

/** Picture tool: fit the picture to the page, or finish. */
function PictureOptions() {
  const has = useTool((s) => !!s.interaction.pictureBox);
  return (
    <>
      <button type="button" className="btn small" disabled={!has} title="Make the picture as big as fits, in the middle of the page" onClick={() => picture.fitPicture('fit')}>
        Fit to page
      </button>
      <button type="button" className="btn small" disabled={!has} title="Make the picture cover the whole page" onClick={() => picture.fitPicture('fill')}>
        Fill page
      </button>
      <button type="button" className="btn small" title="Take back the last change (Ctrl+Z)" onClick={cmd.undo}>
        Undo
      </button>
      <button type="button" className="btn small primary" title="Done (Enter)" onClick={picture.donePicture}>
        Done
      </button>
    </>
  );
}

function BucketOptions() {
  const bucket = useTool((s) => s.bucket);
  const set = (patch: Partial<typeof bucket>) => toolStore.setState({ bucket: { ...toolStore.getState().bucket, ...patch } });
  return (
    <>
      <NumberField label="Tolerance" value={bucket.tolerance} min={0} max={255} precision={0} onChange={(v) => set({ tolerance: v })} title="Painting layers: how different a colour can be and still fill" />
      <NumberField label="Expand" value={bucket.gap} min={0} max={4} precision={0} suffix="px" onChange={(v) => set({ gap: v })} title="Grow the fill under anti-aliased line edges" />
      <button type="button" className={`chip ${bucket.sampleAll ? 'active' : ''}`} title="Use lines on all visible layers as boundaries" onClick={() => set({ sampleAll: !bucket.sampleAll })}>
        Sample all layers
      </button>
    </>
  );
}

function FillToolOptions() {
  const activeId = useSelection((s) => s.activeLayerId);
  const raster = useDocument((s) => s.doc.layers[activeId]?.type === 'raster');
  return raster ? <BucketOptions /> : <FillOptions />;
}

function PenOptions() {
  const drafting = useTool((s) => !!s.interaction.penDraft);
  return drafting ? (
    <>
      <button type="button" className="btn" onClick={() => finishPath(false)}>
        Finish open path (Enter)
      </button>
      <button type="button" className="btn" onClick={() => finishPath(true)}>
        Close shape (C)
      </button>
    </>
  ) : null;
}

function NodeOptions() {
  const nAnchors = useSelection((s) => s.anchors.size);
  const nObjs = useSelection((s) => s.objectIds.length);
  if (!nObjs) return <span className="muted">Click a shape to edit its nodes.</span>;
  return (
    <>
      <span className="muted">{nAnchors ? `${nAnchors} node${nAnchors > 1 ? 's' : ''} selected` : 'No nodes selected'}</span>
      <IconButton icon="corner" title="Convert to corner" disabled={!nAnchors} onClick={() => cmd.convertSelectedAnchors('corner')} />
      <IconButton icon="smooth" title="Convert to smooth" disabled={!nAnchors} onClick={() => cmd.convertSelectedAnchors('smooth')} />
      <IconButton icon="symmetric" title="Convert to symmetric" disabled={!nAnchors} onClick={() => cmd.convertSelectedAnchors('symmetric')} />
      <IconButton icon="closePath" title="Close path" onClick={cmd.closeSelectedPaths} />
      <IconButton icon="openPath" title="Open path (at selected node)" onClick={cmd.openSelectedPaths} />
      <IconButton icon="wand" title="Smooth (auto handles)" onClick={cmd.smoothSelectedPaths} />
    </>
  );
}

export function ToolOptions() {
  const active = useTool((s) => s.active);
  const status = useTool((s) => s.interaction.status);
  const snap = usePrefs((s) => s.snapToGrid);
  const grid = usePrefs((s) => s.showGrid);
  const rulers = usePrefs((s) => s.showRulers);
  const all = usePrefs((s) => s.allTools);
  const tool = TOOLS[active];
  return (
    <div className="tool-options">
      <span className="tool-name">{tool.label}</span>
      {tool.comingIn && <span className="badge">Coming in {tool.comingIn}</span>}
      {active === 'shape' && <ShapeOptions />}
      {active === 'pen' && <PenOptions />}
      {active === 'node' && <NodeOptions />}
      {(active === 'pencil' || active === 'brush' || active === 'eraser') && <BrushOptions tool={active} />}
      {active === 'fill' && <FillToolOptions />}
      {active === 'reveal' && <RevealOptions />}
      {active === 'steps' && <StepsOptions />}
      {active === 'picture' && <PictureOptions />}
      <span className="tool-hint" title={tool.hint}>
        {status || tool.hint}
      </span>
      <div className="tb-spacer" />
      {all && (
        <>
          <IconButton icon="grid" title="Show grid (Ctrl+')" active={grid} onClick={() => prefsStore.getState().set({ showGrid: !grid })} />
          <button type="button" className={`chip ${snap ? 'active' : ''}`} title="Snap to grid (Ctrl+Shift+')" onClick={() => prefsStore.getState().set({ snapToGrid: !snap })}>
            Snap
          </button>
          <IconButton icon="ruler" title="Show rulers (Ctrl+R)" active={rulers} onClick={() => prefsStore.getState().set({ showRulers: !rulers })} />
        </>
      )}
    </div>
  );
}
