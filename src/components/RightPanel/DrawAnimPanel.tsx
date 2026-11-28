/**
 * Settings for the auto "draw the lines, then colour in" animation:
 * a layer section (order, sequence, speed, timing, line style) and a
 * per-shape section (position in the order, timing overrides).
 */
import { useDocument, useSelection } from '@/stores/hooks';
import type { DrawOrderPreset, SceneObject } from '@/types/document';
import { drawDuration, drawOrder, drawSchedule, fillDuration, hasDrawAnim } from '@/engine/animation/drawAnim';
import { play, seek } from '@/engine/animation/playback';
import { ColorField, IconButton, NumberField, Section, Select } from '../common/Fields';
import * as cmd from '@/app/commands';

const PRESETS: { value: DrawOrderPreset | 'custom'; label: string }[] = [
  { value: 'top-bottom', label: 'Top to bottom' },
  { value: 'left-right', label: 'Left to right' },
  { value: 'large-small', label: 'Biggest first' },
  { value: 'small-large', label: 'Smallest first' },
  { value: 'stack', label: 'Layer order' },
  { value: 'custom', label: 'Custom (manual)' },
];

const fmt = (s: number) => `${s.toFixed(1)}s`;

export function DrawAnimLayerSection() {
  const layerId = useSelection((s) => s.activeLayerId);
  const layer = useDocument((s) => s.doc.layers[layerId]);
  const doc = useDocument((s) => s.doc);
  if (!layer || layer.type !== 'vector') return null;
  if (!hasDrawAnim(layer))
    return (
      <Section id="draw-anim" title="Draw & colour animation">
        <p className="note">The lines of every shape on this layer draw themselves, then each shape is coloured in. Ideal for traced pictures.</p>
        <button type="button" className="btn primary small" disabled={!layer.objectIds.length} onClick={() => cmd.enableDrawAnim(layer.id)}>
          Animate drawing
        </button>
      </Section>
    );
  const a = layer.drawAnim;
  const set = (patch: Partial<typeof a>) => cmd.setDrawAnim(layer.id, patch);
  const { total } = drawSchedule(doc, layer);
  return (
    <Section id="draw-anim" title="Draw & colour animation">
      <div className="row">
        <button
          type="button"
          className="btn primary small"
          onClick={() => {
            seek(0);
            play();
          }}
        >
          ▶ Preview
        </button>
        <span className="muted small">
          {drawOrder(doc, layer).length} shapes · {fmt(total)}
        </span>
      </div>
      <Select label="Order" value={a.orderPreset} options={PRESETS} onChange={(v) => v !== 'custom' && set({ orderPreset: v })} title="Which shapes are drawn first" />
      <Select
        label="Sequence"
        value={a.sequence}
        options={[
          { value: 'outlines-first', label: 'All lines, then colours' },
          { value: 'shape-by-shape', label: 'Line + colour per shape' },
        ]}
        onChange={(v) => set({ sequence: v })}
      />
      <Select
        label="Colouring"
        value={a.fillStyle}
        options={[
          { value: 'brush', label: 'Brush strokes' },
          { value: 'wipe', label: 'Sweep' },
          { value: 'fade', label: 'Fade in' },
        ]}
        onChange={(v) => set({ fillStyle: v })}
      />
      <div className="row">
        <NumberField label="Line speed" value={a.drawSpeed} min={20} max={10000} step={20} precision={0} suffix="px/s" onChange={(v) => set({ drawSpeed: v })} title="How fast lines are drawn" />
      </div>
      <div className="row">
        <NumberField label="Min" value={a.minDraw} min={0} max={20} step={0.1} precision={1} suffix="s" onChange={(v) => set({ minDraw: v })} title="Shortest time to draw one shape" />
        <NumberField label="Max" value={a.maxDraw} min={0.1} max={60} step={0.1} precision={1} suffix="s" onChange={(v) => set({ maxDraw: v })} title="Longest time to draw one shape" />
      </div>
      <div className="row">
        <NumberField label="Colour" value={a.fillDuration} min={0} max={20} step={0.1} precision={1} suffix="s" onChange={(v) => set({ fillDuration: v })} title="Time to colour in each shape" />
        <NumberField label="Pause" value={a.gap} min={0} max={10} step={0.05} precision={2} suffix="s" onChange={(v) => set({ gap: v })} title="Pause between shapes" />
      </div>
      <NumberField label="Start at" value={a.startAt} min={0} max={600} step={0.1} precision={1} suffix="s" onChange={(v) => set({ startAt: v })} />
      <ColorField label="Line colour" value={a.lineColor} onChange={(c) => set({ lineColor: c })} title="Line drawn for shapes without their own stroke" />
      <NumberField label="Line width" value={a.lineWidth} min={0.5} max={50} step={0.5} precision={1} suffix="px" onChange={(v) => set({ lineWidth: v })} />
      <label className="check">
        <input type="checkbox" checked={a.keepLines} onChange={(e) => set({ keepLines: e.target.checked })} /> Keep lines after colouring
      </label>
      <label className="check">
        <input type="checkbox" checked={!!a.palette} onChange={(e) => set({ palette: e.target.checked })} /> Show colour palette (brush picks each colour)
      </label>
      {a.palette && <NumberField label="Pick time" value={a.pickDuration ?? 0.7} min={0.1} max={5} step={0.1} precision={1} suffix="s" onChange={(v) => set({ pickDuration: v })} title="Time for the brush to go to the palette and back" />}
      <label className="check">
        <input type="checkbox" checked={a.pencil} onChange={(e) => set({ pencil: e.target.checked })} /> Show pencil while drawing lines
      </label>
      <div className="row">
        <button type="button" className="btn small" onClick={cmd.fitTimelineToAnimation}>
          Fit timeline
        </button>
        <button type="button" className="btn small" onClick={() => cmd.removeDrawAnim(layer.id)}>
          Remove animation
        </button>
      </div>
    </Section>
  );
}

export function DrawAnimObjectSection({ obj }: { obj: SceneObject }) {
  const doc = useDocument((s) => s.doc);
  const layer = doc.layers[obj.layerId];
  if (!hasDrawAnim(layer)) return null;
  const order = drawOrder(doc, layer);
  const idx = order.indexOf(obj.id);
  const item = drawSchedule(doc, layer).items.find((i) => i.objectId === obj.id);
  const ov = layer.drawAnim.overrides[obj.id] ?? {};
  return (
    <Section id="draw-anim-object" title="Drawing animation">
      <div className="row">
        <span className="muted small">
          Drawn {idx + 1} of {order.length}
          {item ? ` · ${fmt(item.drawStart)}` : ''}
        </span>
        <IconButton icon="up" title="Draw earlier" disabled={idx <= 0} onClick={() => cmd.moveInDrawOrder(obj.id, -1)} size={14} />
        <IconButton icon="down" title="Draw later" disabled={idx >= order.length - 1} onClick={() => cmd.moveInDrawOrder(obj.id, 1)} size={14} />
      </div>
      <div className="row">
        <NumberField label="Draw" value={ov.draw ?? +drawDuration(obj, layer.drawAnim).toFixed(2)} min={0} max={60} step={0.1} precision={1} suffix="s" onChange={(v) => cmd.setDrawOverride(obj.id, { draw: v })} title="Time to draw this shape's lines" />
        <NumberField label="Colour" value={ov.fill ?? +fillDuration(obj, layer.drawAnim).toFixed(2)} min={0} max={60} step={0.1} precision={1} suffix="s" onChange={(v) => cmd.setDrawOverride(obj.id, { fill: v })} title="Time to colour in this shape" />
      </div>
      {(ov.draw !== undefined || ov.fill !== undefined) && (
        <button type="button" className="btn small" onClick={() => cmd.setDrawOverride(obj.id, { draw: undefined, fill: undefined })}>
          Use automatic timing
        </button>
      )}
    </Section>
  );
}
