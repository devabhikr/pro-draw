/**
 * Settings for the auto "draw the lines, then colour in" animation:
 * a layer section (order, sequence, speed, timing, line style) and a
 * per-shape section (position in the order, timing overrides).
 */
import { useState } from 'react';
import { useAllTools, useDocument, useSelection, useUi } from '@/stores/hooks';
import { uiStore } from '@/stores/uiStore';
import type { DrawAnimation, DrawOrderPreset, Id, Layer, ProjectDocument, SceneObject, ShapeMove, VideoTheme } from '@/types/document';
import { backgroundColour, drawDuration, drawOrder, drawSchedule, fillDuration, hasDrawAnim, mirrorOn, twinsOf } from '@/engine/animation/drawAnim';
import { guessOn } from '@/engine/theme/guess';
import { play, seek } from '@/engine/animation/playback';
import { SHAPE_MOVES } from '@/engine/animation/shapeMoves';
import { outlinesFromStart } from '@/engine/theme/style';
import { ColorField, IconButton, NumberField, Section, Select, Slider } from '../common/Fields';
import * as cmd from '@/app/commands';

const PRESETS: { value: DrawOrderPreset | 'custom'; label: string }[] = [
  { value: 'smart', label: 'Smart: outline first, then details' },
  { value: 'top-bottom', label: 'Top to bottom' },
  { value: 'left-right', label: 'Left to right' },
  { value: 'large-small', label: 'Biggest first' },
  { value: 'small-large', label: 'Smallest first' },
  { value: 'stack', label: 'Layer order' },
  { value: 'custom', label: 'Custom (manual)' },
];

const fmt = (s: number) => `${s.toFixed(1)}s`;

const swatchOf = (o: SceneObject) => (o.fill.kind === 'solid' ? o.fill.color : o.stroke.paint.kind === 'solid' ? o.stroke.paint.color : '#888');

/**
 * "Matching sides" on/off: in a picture that is the same left and right (a butterfly),
 * each part's twin on the other side gets the same colour straight after it.
 * It is for the whole video (every layer), so one tap is enough.
 */
function MirrorButton({ doc, layer }: { doc: ProjectDocument; layer: Layer & { drawAnim: DrawAnimation } }) {
  const on = mirrorOn(doc);
  const pairs = on ? twinsOf(doc, layer).size / 2 : 0;
  return (
    <div className="row">
      <button
        type="button"
        className={`btn small ${on ? 'primary' : ''}`}
        data-testid="mirror-order"
        aria-pressed={on}
        onClick={() => cmd.setTheme({ mirror: !on })}
        title="For a picture that is the same on both sides: colour one part, then its twin on the other side with the same colour, before a new colour"
      >
        ↔ Matching sides: {on ? 'ON' : 'OFF'}
      </button>
      {on && <span className="muted small">{pairs ? `${pairs} pair${pairs > 1 ? 's' : ''} found` : 'No matching pairs here'}</span>}
    </div>
  );
}

/**
 * The drawing order as a list: drag a row to move it, or use "Click shapes in order"
 * to click them on the canvas one after another. Numbers match the badges on the canvas.
 */
function OrderList({ doc, layer }: { doc: ProjectDocument; layer: Layer & { drawAnim: DrawAnimation } }) {
  const order = drawOrder(doc, layer);
  const pick = useUi((s) => s.orderPick);
  const show = useUi((s) => s.showOrderNumbers);
  // Guessing game: a ? on each coloured shape; lit when that shape asks "what colour?".
  const asks = guessOn(doc) && layer.drawAnim.palette ? new Set(drawSchedule(doc, layer).items.filter((it) => it.guess).map((it) => it.objectId)) : null;
  const twins = mirrorOn(doc) ? twinsOf(doc, layer) : null;
  const [drag, setDrag] = useState<number | null>(null);
  const [over, setOver] = useState<number | null>(null);
  const picking = pick?.layerId === layer.id;
  const drop = (to: number) => {
    if (drag === null || drag === to) return;
    const next = order.slice();
    const [id] = next.splice(drag, 1);
    next.splice(to, 0, id);
    cmd.setDrawOrder(layer.id, next);
  };
  return (
    <div className="order-block">
      <div className="row">
        {picking ? (
          <button type="button" className="btn primary small" onClick={cmd.endOrderPick}>
            Done ({pick.picked.length} picked)
          </button>
        ) : (
          <button type="button" className="btn small" onClick={() => cmd.startOrderPick(layer.id)} title="Click the shapes on the canvas in the order you want">
            Click shapes in order
          </button>
        )}
        <label className="check small">
          <input type="checkbox" checked={show} onChange={(e) => uiStore.setState({ showOrderNumbers: e.target.checked })} /> Numbers
        </label>
      </div>
      <ol className="order-list" aria-label="Drawing order" onMouseLeave={() => uiStore.setState({ orderHover: null })}>
        {order.map((id, i) => {
          const o = doc.objects[id] as SceneObject;
          return (
            <li
              key={id}
              draggable
              className={`${drag === i ? 'dragging' : ''} ${over === i && drag !== null && drag !== i ? (drag < i ? 'drop-after' : 'drop-before') : ''}`}
              onDragStart={(e) => {
                setDrag(i);
                e.dataTransfer.effectAllowed = 'move';
                e.dataTransfer.setData('text/plain', id);
              }}
              onDragOver={(e) => {
                e.preventDefault();
                setOver(i);
              }}
              onDrop={(e) => {
                e.preventDefault();
                drop(i);
                setDrag(null);
                setOver(null);
              }}
              onDragEnd={() => {
                setDrag(null);
                setOver(null);
              }}
              onMouseEnter={() => uiStore.setState({ orderHover: id })}
              title="Drag to change when this shape is drawn"
            >
              <span className="order-num">{i + 1}</span>
              <span className="order-swatch" style={{ background: swatchOf(o) }} />
              <span className="order-name">{o.name}</span>
              {twins?.has(id) && (
                <span className="order-twin muted small" title="Twin of the part next to it (other side)">
                  ↔
                </span>
              )}
              {asks && fillDuration(o, layer.drawAnim, backgroundColour(doc), doc) > 0 && (
                <button
                  type="button"
                  className={`order-guess ${asks.has(id) ? 'on' : ''}`}
                  data-testid="order-guess"
                  aria-pressed={asks.has(id)}
                  title={asks.has(id) ? 'Asks "What colour?" here. Tap to stop asking.' : 'Tap to ask "What colour?" for this shape'}
                  onClick={(e) => {
                    e.stopPropagation();
                    cmd.setShapeGuess(id, !asks.has(id));
                  }}
                >
                  ?
                </button>
              )}
              <span className="order-grip" aria-hidden>
                ⋮⋮
              </span>
            </li>
          );
        })}
      </ol>
    </div>
  );
}

/** The move every part does when it is coloured (the whole video); one shape can have its own. */
export function PartMoveSelect({ move }: { move: VideoTheme['partMove'] }) {
  return (
    <div data-testid="part-move">
      <Select
        label="When a part is coloured, it does"
        value={move ?? ''}
        options={[{ value: '', label: 'Nothing' }, { value: 'mix', label: 'A mix of moves' }, ...SHAPE_MOVES]}
        onChange={(v) => cmd.setTheme({ partMove: v || undefined })}
        title="Every part does this move when its colouring is done. Tap one shape to give it its own move."
      />
    </div>
  );
}

/** One shape's own move, with a button to watch it. */
function ShapeMoveRow({ id, own, end, all }: { id: Id; own: ShapeMove | 'none' | undefined; end: number | undefined; all: VideoTheme['partMove'] }) {
  const allName = all === 'mix' ? 'a mix' : (SHAPE_MOVES.find((m) => m.value === all)?.label ?? 'nothing');
  return (
    <div className="row" data-testid="shape-move">
      <Select
        label="Move when coloured"
        value={own ?? ''}
        options={[{ value: '', label: `Same as all parts (${allName})` }, { value: 'none', label: 'Stay still' }, ...SHAPE_MOVES]}
        onChange={(v) => cmd.setShapeMove(id, v || undefined)}
        title="What this shape does when its colouring is done"
      />
      {end !== undefined && (
        <button
          type="button"
          className="btn small"
          data-testid="shape-move-play"
          title="Play from just before this shape moves"
          onClick={() => {
            seek(Math.max(0, end - 0.4));
            play();
          }}
        >
          ▶ See it
        </button>
      )}
    </div>
  );
}

/** Other animated layers this one can wait for. */
function afterOptions(doc: ProjectDocument, self: Id) {
  return [{ value: '', label: 'Nothing (use Start at)' }, ...doc.layerOrder.filter((id) => id !== self && hasDrawAnim(doc.layers[id])).map((id) => ({ value: id, label: doc.layers[id].name }))];
}

/** One slider for the thickness of every line on the layer (the traced lines), also after tracing. */
function LineThickness({ doc, layerId }: { doc: ProjectDocument; layerId: Id }) {
  const ids = cmd.lineObjectIds(doc, layerId);
  if (!ids.length) return null;
  const widths = ids.map((id) => (doc.objects[id] as SceneObject).stroke.width).sort((a, b) => a - b);
  const mid = widths[Math.floor(widths.length / 2)];
  const mixed = widths[0] !== widths[widths.length - 1];
  return (
    <div className="line-thickness" title="Makes every line on this layer this thick">
      <Slider label={mixed ? 'Line thickness (mixed)' : 'Line thickness'} suffix=" px" min={0.5} max={40} step={0.5} value={Math.round(mid * 2) / 2} onChange={(v) => cmd.setLayerLineWidth(layerId, v)} />
    </div>
  );
}

export function DrawAnimLayerSection() {
  const layerId = useSelection((s) => s.activeLayerId);
  const layer = useDocument((s) => s.doc.layers[layerId]);
  const doc = useDocument((s) => s.doc);
  const all = useAllTools();
  if (!layer || layer.type !== 'vector') return null;
  if (!hasDrawAnim(layer))
    return (
      <Section id="draw-anim" title="Draw & colour animation">
        <p className="note">The lines of every shape on this layer draw themselves, then each shape is coloured in. Ideal for traced pictures.</p>
        <LineThickness doc={doc} layerId={layer.id} />
        <button type="button" className="btn primary small" disabled={!layer.objectIds.length} onClick={() => cmd.enableDrawAnim(layer.id)}>
          Animate drawing
        </button>
      </Section>
    );
  const a = layer.drawAnim;
  const set = (patch: Partial<typeof a>) => cmd.setDrawAnim(layer.id, patch);
  const { total } = drawSchedule(doc, layer);
  // "Colour only" style: this layer's lines are there from the start, so line settings do nothing.
  const linesShown = outlinesFromStart(doc) && !a.colourOnly;
  return (
    <Section id="draw-anim" title="Draw & colour animation">
      {linesShown && <p className="note">Colour only style: these lines are there from the start. Only the colouring moves.</p>}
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
      <LineThickness doc={doc} layerId={layer.id} />
      <Select label="Order" value={a.orderPreset} options={PRESETS} onChange={(v) => v !== 'custom' && set({ orderPreset: v })} title="Which shapes are drawn first. Pick one, then fine-tune below." />
      <MirrorButton doc={doc} layer={layer} />
      <PartMoveSelect move={doc.theme?.partMove} />
      <OrderList doc={doc} layer={layer} />
      <label className="check">
        <input type="checkbox" checked={!!a.colourOnly} onChange={(e) => set({ colourOnly: e.target.checked })} /> Colour only (lines are on another layer)
      </label>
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
      {!linesShown && <div className="row">
        <NumberField label="Line speed" value={a.drawSpeed} min={20} max={10000} step={20} precision={0} suffix="px/s" onChange={(v) => set({ drawSpeed: v })} title="How fast lines are drawn" />
      </div>}
      {!linesShown && <div className="row">
        <NumberField label="Min" value={a.minDraw} min={0} max={20} step={0.1} precision={1} suffix="s" onChange={(v) => set({ minDraw: v })} title="Shortest time to draw one shape" />
        <NumberField label="Max" value={a.maxDraw} min={0.1} max={60} step={0.1} precision={1} suffix="s" onChange={(v) => set({ maxDraw: v })} title="Longest time to draw one shape" />
      </div>}
      <div className="row">
        <NumberField label="Colour" value={a.fillDuration} min={0} max={20} step={0.1} precision={1} suffix="s" onChange={(v) => set({ fillDuration: v })} title="Time to colour in each shape" />
        <NumberField label="Pause" value={a.gap} min={0} max={10} step={0.05} precision={2} suffix="s" onChange={(v) => set({ gap: v })} title="Pause between shapes" />
      </div>
      <div className="row">
        {a.fillStyle === 'brush' && (
          <NumberField label="Brush speed" value={a.fillSpeed ?? 0} min={0} max={10000} step={50} precision={0} suffix="px/s" onChange={(v) => set({ fillSpeed: v > 0 ? v : undefined })} title="How fast the brush paints. Big shapes take longer. 0 = every shape takes the Colour time." />
        )}
        <NumberField label="Part pause" value={a.partPause ?? 0} min={0} max={10} step={0.1} precision={1} suffix="s" onChange={(v) => set({ partPause: v })} title="Extra pause before a new part of the picture (a shape that does not touch the one before)" />
      </div>
      {a.fillStyle === 'brush' && (
        <div className="row">
          <NumberField label="Brush size" value={a.brushSize ?? 1} min={0.5} max={4} step={0.25} precision={2} suffix="×" onChange={(v) => set({ brushSize: v === 1 ? undefined : v })} title="How big the colouring brush is. 1 = normal, 2 = twice as wide, up to 4." />
          <span />
        </div>
      )}
      <Select label="Start after" value={a.startAfter ?? ''} options={afterOptions(doc, layer.id)} onChange={(v) => set({ startAfter: v || null })} title="Wait until another layer has finished (for example colours after lines)" />
      <NumberField label={a.startAfter ? 'Then wait' : 'Start at'} value={a.startAt} min={0} max={600} step={0.1} precision={1} suffix="s" onChange={(v) => set({ startAt: v })} />
      {!a.colourOnly && (
        <>
          {all && <ColorField label="Line colour" value={a.lineColor} onChange={(c) => set({ lineColor: c })} title="Line drawn for shapes without their own stroke" />}
          {all && <NumberField label="Line width" value={a.lineWidth} min={0.5} max={50} step={0.5} precision={1} suffix="px" onChange={(v) => set({ lineWidth: v })} />}
          <label className="check">
            <input type="checkbox" checked={a.keepLines} onChange={(e) => set({ keepLines: e.target.checked })} /> Keep lines after colouring
          </label>
        </>
      )}
      <label className="check" title="Shapes the same colour as the background (like white on white) just appear, because painting them shows nothing">
        <input type="checkbox" checked={!a.colourBackgroundShapes} onChange={(e) => set({ colourBackgroundShapes: !e.target.checked })} /> Skip shapes same colour as background
      </label>
      <label className="check">
        <input type="checkbox" checked={!!a.palette} onChange={(e) => set({ palette: e.target.checked })} /> Show colour palette (brush picks each colour)
      </label>
      <ColourPictureBlock layerId={layer.id} a={a} />
      {a.palette && <NumberField label="Pick time" value={a.pickDuration ?? 0.7} min={0.1} max={5} step={0.1} precision={1} suffix="s" onChange={(v) => set({ pickDuration: v })} title="Time for the brush to go to the palette and back" />}
      {!a.colourOnly && !linesShown && (
        <label className="check">
          <input type="checkbox" checked={a.pencil} onChange={(e) => set({ pencil: e.target.checked })} /> Show pen while drawing lines
        </label>
      )}
      {!a.colourOnly && !linesShown && a.pencil && (
        <Select
          label="Pen"
          value={a.pen ?? 'pencil'}
          options={[
            { value: 'marker', label: 'Marker pen' },
            { value: 'pencil', label: 'Pencil' },
          ]}
          onChange={(v) => set({ pen: v })}
        />
      )}
      <label className="check" title="A cartoon hand holds the pen while drawing and the brush while colouring">
        <input type="checkbox" checked={!!a.hand} onChange={(e) => cmd.setHandForAll(e.target.checked)} /> Show a hand holding the pen and brush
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

/**
 * Colour from picture: each shape is coloured with its own part of a coloured
 * picture (shading, shine and glitter too), revealed by the brush.
 */
function ColourPictureBlock({ layerId, a }: { layerId: Id; a: DrawAnimation }) {
  const p = a.picture;
  return (
    <div className="colour-picture" data-testid="colour-picture">
      <span className="muted small">Colour from picture {p ? '(on)' : ''}</span>
      <p className="note">The brush uncovers a coloured picture part by part, with all its shading, shine and glitter.</p>
      <div className="row">
        <button type="button" className="btn small" data-testid="colour-picture-traced" onClick={() => cmd.colourFromTracedPicture(layerId)} title="Use the picture these shapes were traced from">
          Use traced picture
        </button>
        <label className="btn small" title="A coloured version of the same drawing (for example made by AI)">
          Pick coloured picture…
          <input
            type="file"
            accept="image/*"
            hidden
            data-testid="colour-picture-file"
            onChange={(e) => {
              const f = e.target.files?.[0];
              e.target.value = '';
              if (f) void cmd.colourFromPictureFile(layerId, f);
            }}
          />
        </label>
      </div>
      {p && (
        <>
          <label className="check">
            <input type="checkbox" data-testid="colour-picture-shine" checked={!!p.shine} onChange={(e) => cmd.setDrawAnim(layerId, { picture: { ...p, shine: e.target.checked } })} /> Each part twinkles and shines when done
          </label>
          <button type="button" className="btn small" data-testid="colour-picture-off" onClick={() => cmd.removeColourPicture(layerId)}>
            Back to flat colours
          </button>
        </>
      )}
    </div>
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
        <NumberField label="Colour" value={ov.fill ?? +fillDuration(obj, layer.drawAnim, backgroundColour(doc), doc).toFixed(2)} min={0} max={60} step={0.1} precision={1} suffix="s" onChange={(v) => cmd.setDrawOverride(obj.id, { fill: v })} title="Time to colour in this shape" />
      </div>
      {guessOn(doc) && layer.drawAnim.palette && fillDuration(obj, layer.drawAnim, backgroundColour(doc), doc) > 0 && (
        <label className="check" data-testid="shape-guess">
          <input type="checkbox" checked={!!item?.guess} onChange={(e) => cmd.setShapeGuess(obj.id, e.target.checked)} /> Ask &quot;What colour?&quot; for this shape (guessing game)
        </label>
      )}
      {fillDuration(obj, layer.drawAnim, backgroundColour(doc), doc) > 0 && <ShapeMoveRow id={obj.id} own={ov.move} end={item?.move ? item.fillEnd : undefined} all={doc.theme?.partMove} />}
      {(ov.draw !== undefined || ov.fill !== undefined) && (
        <button type="button" className="btn small" onClick={() => cmd.setDrawOverride(obj.id, { draw: undefined, fill: undefined })}>
          Use automatic timing
        </button>
      )}
    </Section>
  );
}
