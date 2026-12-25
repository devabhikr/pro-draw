/** Right properties panel: selected object, fill, stroke, path and document settings. */
import { useState } from 'react';
import type { Paint, SceneObject, StrokeStyle } from '@/types/document';
import { useAllTools, useDocument, useSelection, useTool } from '@/stores/hooks';
import { documentStore } from '@/stores/documentStore';
import { toolStore } from '@/stores/toolStore';
import { geometryBounds } from '@/engine/paths/pathOps';
import { selectionBounds } from '@/engine/selection/geometry';
import { rotateTransform } from '@/engine/selection/transformBox';
import { updateObjects } from '@/engine/document/mutations';
import { DrawAnimLayerSection, DrawAnimObjectSection } from './DrawAnimPanel';
import { NumberField, Section, Select, Slider, ColorField, IconButton } from '../common/Fields';
import { PaintEditor } from './PaintEditor';
import { isFacePart, STICKERS } from '@/engine/theme/stickers';
import * as cmd from '@/app/commands';

function TransformSection({ objs }: { objs: SceneObject[] }) {
  const doc = useDocument((s) => s.doc);
  const ids = objs.map((o) => o.id);
  const b = selectionBounds(doc, ids);
  const single = objs.length === 1 ? objs[0] : null;
  if (!b) return null;
  const local = single ? geometryBounds(single.geometry) : null;
  const w = single && local ? (local.maxX - local.minX) * Math.abs(single.transform.scaleX) : b.maxX - b.minX;
  const h = single && local ? (local.maxY - local.minY) * Math.abs(single.transform.scaleY) : b.maxY - b.minY;

  const moveTo = (axis: 'x' | 'y', v: number) => {
    const delta = v - (axis === 'x' ? b.minX : b.minY);
    cmd.updateSelected('Move', (o) => ({ ...o, transform: { ...o.transform, [axis]: o.transform[axis] + delta } }));
  };
  const resize = (axis: 'w' | 'h', v: number) => {
    if (!single || !local) return;
    const lsize = axis === 'w' ? local.maxX - local.minX : local.maxY - local.minY;
    if (lsize <= 0 || v <= 0) return;
    const key = axis === 'w' ? 'scaleX' : 'scaleY';
    const sign = Math.sign(single.transform[key]) || 1;
    // Resize around the visual centre.
    cmd.updateSelected('Resize', (o) => {
      const t0 = o.transform;
      const c = { x: (local.minX + local.maxX) / 2, y: (local.minY + local.maxY) / 2 };
      const r = (t0.rotation * Math.PI) / 180;
      const before = { x: t0.scaleX * c.x, y: t0.scaleY * c.y };
      const t1 = { ...t0, [key]: (sign * v) / lsize };
      const after = { x: t1.scaleX * c.x, y: t1.scaleY * c.y };
      const dx = before.x - after.x;
      const dy = before.y - after.y;
      return { ...o, transform: { ...t1, x: t0.x + dx * Math.cos(r) - dy * Math.sin(r), y: t0.y + dx * Math.sin(r) + dy * Math.cos(r) } };
    });
  };
  return (
    <Section id="transform" title="Transform">
      <div className="grid2">
        <NumberField label="X" value={b.minX} onChange={(v) => moveTo('x', v)} />
        <NumberField label="Y" value={b.minY} onChange={(v) => moveTo('y', v)} />
        <NumberField label="W" value={w} min={0.01} disabled={!single} onChange={(v) => resize('w', v)} title={single ? '' : 'Select one object to resize numerically'} />
        <NumberField label="H" value={h} min={0.01} disabled={!single} onChange={(v) => resize('h', v)} />
        <NumberField label="∠" suffix="°" value={single ? single.transform.rotation : null} disabled={!single} onChange={(v) => cmd.updateSelected('Rotate', (o) => ({ ...o, transform: rotateTransform(o, o.transform, v) }))} title="Rotation" />
        <div className="row">
          <IconButton icon="swap" title="Flip horizontal" onClick={() => cmd.updateSelected('Flip horizontal', (o) => ({ ...o, transform: { ...o.transform, scaleX: -o.transform.scaleX } }))} />
          <IconButton icon="swap" className="rot90" title="Flip vertical" onClick={() => cmd.updateSelected('Flip vertical', (o) => ({ ...o, transform: { ...o.transform, scaleY: -o.transform.scaleY } }))} />
        </div>
      </div>
      <Slider
        label="Opacity"
        suffix="%"
        value={Math.round((objs[0]?.opacity ?? 1) * 100)}
        onChange={(v) => cmd.liveEditSelected('Opacity', (o) => ({ ...o, opacity: v / 100 }))}
      />
    </Section>
  );
}

function FillSection({ objs }: { objs: SceneObject[] }) {
  const secondary = useTool((s) => s.secondaryColor);
  const first = objs[0];
  const openCount = objs.filter((o) => !o.geometry.closed).length;
  return (
    <Section id="fill" title="Fill">
      <PaintEditor
        paint={first.fill}
        secondary={secondary}
        onChange={(p) => cmd.updateSelected('Fill', (o) => ({ ...o, fill: p }))}
        onLive={(p) => cmd.liveEditSelected('Fill colour', (o) => ({ ...o, fill: p }))}
      />
      {openCount > 0 && first.fill.kind !== 'none' && <p className="note">Open paths fill to an implied straight edge. Close the path for a proper shape.</p>}
      <Select
        label="Rule"
        value={first.fillRule}
        options={[
          { value: 'nonzero', label: 'Non-zero' },
          { value: 'evenodd', label: 'Even-odd (holes)' },
        ]}
        onChange={(v) => cmd.updateSelected('Fill rule', (o) => ({ ...o, fillRule: v }))}
      />
    </Section>
  );
}

function StrokeSection({ objs }: { objs: SceneObject[] }) {
  const first = objs[0];
  const s = first.stroke;
  const set = (label: string, patch: Partial<StrokeStyle>, live = false) =>
    (live ? cmd.liveEditSelected : cmd.updateSelected)(label, (o) => ({ ...o, stroke: { ...o.stroke, ...patch } }));
  const all = useAllTools();
  return (
    <Section id="stroke" title="Stroke">
      <PaintEditor paint={s.paint} secondary="#000000" allowGradient={false} onChange={(p) => set('Stroke', { paint: p })} onLive={(p) => set('Stroke colour', { paint: p }, true)} />
      <div className="grid2">
        <NumberField label="Width" value={s.width} min={0} step={0.5} onChange={(v) => set('Stroke width', { width: v })} />
        <Select
          value={s.dash ? 'dash' : 'solid'}
          options={[
            { value: 'solid', label: 'Solid' },
            { value: 'dash', label: 'Dashed' },
          ]}
          onChange={(v) => set('Stroke dash', { dash: v === 'dash' ? [s.width * 3, s.width * 2] : null })}
        />
        {all && (
          <>
        <Select
          label="Cap"
          value={s.cap}
          options={[
            { value: 'butt', label: 'Butt' },
            { value: 'round', label: 'Round' },
            { value: 'square', label: 'Square' },
          ]}
          onChange={(v) => set('Stroke cap', { cap: v })}
        />
        <Select
          label="Join"
          value={s.join}
          options={[
            { value: 'miter', label: 'Miter' },
            { value: 'round', label: 'Round' },
            { value: 'bevel', label: 'Bevel' },
          ]}
          onChange={(v) => set('Stroke join', { join: v })}
        />
          </>
        )}
      </div>
    </Section>
  );
}

function PathSection({ objs }: { objs: SceneObject[] }) {
  const [strength, setStrength] = useState(35);
  const nAnchors = useSelection((s) => s.anchors.size);
  const total = objs.reduce((n, o) => n + o.geometry.anchors.length, 0);
  const closed = objs.every((o) => o.geometry.closed);
  const open = objs.every((o) => !o.geometry.closed);
  return (
    <Section id="path" title="Path & curves">
      <div className="path-stats">
        <span className={`pill ${closed ? 'ok' : open ? 'warn' : ''}`}>{closed ? 'Closed shape' : open ? 'Open path' : 'Mixed'}</span>
        <span className="muted">
          {total} node{total === 1 ? '' : 's'}
          {nAnchors ? ` · ${nAnchors} selected` : ''}
        </span>
      </div>
      <div className="row wrap">
        <button type="button" className="btn small" disabled={closed} onClick={cmd.closeSelectedPaths}>
          Close path
        </button>
        <button type="button" className="btn small" disabled={open} onClick={cmd.openSelectedPaths}>
          Open path
        </button>
        <button type="button" className="btn small" onClick={() => toolStore.getState().setActive('node')}>
          Edit nodes
        </button>
      </div>
      <div className="row wrap">
        <span className="muted small">Nodes:</span>
        <button type="button" className="btn small" disabled={!nAnchors} onClick={() => cmd.convertSelectedAnchors('corner')}>
          Corner
        </button>
        <button type="button" className="btn small" disabled={!nAnchors} onClick={() => cmd.convertSelectedAnchors('smooth')}>
          Smooth
        </button>
        <button type="button" className="btn small" disabled={!nAnchors} onClick={() => cmd.convertSelectedAnchors('symmetric')}>
          Symmetric
        </button>
      </div>
      <div className="row">
        <button type="button" className="btn small" onClick={cmd.smoothSelectedPaths} title="Generate smooth handles for the selected nodes (or all nodes)">
          Auto-smooth {nAnchors ? 'selected' : 'all'}
        </button>
      </div>
      <Slider label="Smoothing" value={strength} onChange={setStrength} suffix="%" />
      <button type="button" className="btn small" onClick={() => cmd.simplifySelectedPaths(strength)} title="Refit the path with fewer nodes, keeping its shape">
        Simplify path
      </button>
    </Section>
  );
}

function DocumentSection() {
  const canvas = useDocument((s) => s.doc.canvas);
  const set = (patch: Partial<typeof canvas>, label = 'Canvas settings') => documentStore.getState().apply(label, (d) => ({ ...d, canvas: { ...d.canvas, ...patch } }));
  const all = useAllTools();
  return (
    <Section id="document" title="Document">
      <div className="grid2">
        <NumberField label="W" value={canvas.width} min={1} max={16384} precision={0} onChange={(v) => set({ width: Math.round(v) })} />
        <NumberField label="H" value={canvas.height} min={1} max={16384} precision={0} onChange={(v) => set({ height: Math.round(v) })} />
      </div>
      <ColorField label="Background" value={canvas.background} onChange={(c) => cmd.liveEdit('Background', (d) => ({ ...d, canvas: { ...d.canvas, background: c } }))} />
      {(all || canvas.transparent) && (
      <label className="check">
        <input type="checkbox" checked={canvas.transparent} onChange={(e) => set({ transparent: e.target.checked })} /> Transparent background
      </label>
      )}
    </Section>
  );
}

/** A moving sticker: its look and when it shows in the video. */
function StickerSection({ obj }: { obj: SceneObject }) {
  const st = obj.sticker!;
  const looks = STICKERS.filter((s) => s.kind === st.kind);
  const appear = st.appear === 'start' ? 'start' : typeof st.appear === 'number' ? 'time' : st.appear === 'talk' ? 'talk' : 'done';
  return (
    <Section id="sticker" title="Moving sticker">
      <p className="note">Drag it to move it. Pull a corner to make it bigger, or the round handle to turn it.</p>
      {looks.length > 1 && !isFacePart(st) && <Select label="Look" value={st.variant} options={looks.map((s) => ({ value: s.variant, label: s.name }))} onChange={(v) => cmd.setSticker({ variant: v })} />}
      <Select
        label="Shows"
        value={appear}
        options={[
          { value: 'done', label: 'When the picture is done' },
          { value: 'start', label: 'From the start' },
          { value: 'time', label: 'At a time…' },
          ...(isFacePart(st) ? [{ value: 'talk' as const, label: 'When it starts talking' }] : []),
        ]}
        onChange={(v) => cmd.setSticker({ appear: v === 'time' ? 1 : v })}
      />
      {typeof st.appear === 'number' && <NumberField label="At" value={st.appear} min={0} max={3600} step={0.5} precision={1} suffix="s" onChange={(v) => cmd.setSticker({ appear: v })} />}
      <button type="button" className="btn small" onClick={() => cmd.openDialog('stickers')}>
        Add another sticker
      </button>
    </Section>
  );
}

function DefaultStyleSection() {
  const fill = useTool((s) => s.fill);
  const stroke = useTool((s) => s.stroke);
  const secondary = useTool((s) => s.secondaryColor);
  const setFill = (p: Paint) => toolStore.setState({ fill: p });
  return (
    <Section id="defaults" title="New shape style">
      <span className="muted small">Fill</span>
      <PaintEditor paint={fill} secondary={secondary} onChange={setFill} onLive={setFill} />
      <span className="muted small">Stroke</span>
      <PaintEditor paint={stroke.paint} secondary="#000" allowGradient={false} onChange={(p) => toolStore.setState({ stroke: { ...stroke, paint: p } })} onLive={(p) => toolStore.setState({ stroke: { ...stroke, paint: p } })} />
      <NumberField label="Stroke width" value={stroke.width} min={0} step={0.5} onChange={(v) => toolStore.setState({ stroke: { ...stroke, width: v } })} />
      <ColorField label="Secondary" title="Second gradient colour" value={secondary} onChange={(c) => toolStore.setState({ secondaryColor: c })} />
    </Section>
  );
}

export function PropertiesPanel() {
  const ids = useSelection((s) => s.objectIds);
  const objects = useDocument((s) => s.doc.objects);
  const objs = ids.map((id) => objects[id]).filter((o): o is SceneObject => !!o);
  const single = objs.length === 1 ? objs[0] : null;
  const all = useAllTools();
  return (
    <div className="properties">
      {objs.length === 0 ? (
        <>
          <div className="panel-empty">
            <strong>Nothing selected</strong>
            <span>Select a shape to edit its fill, stroke and curves.</span>
          </div>
          <DrawAnimLayerSection />
          <DocumentSection />
          {all && <DefaultStyleSection />}
        </>
      ) : (
        <>
          <div className="selection-title">
            {single ? (
              <input
                value={single.name}
                aria-label="Object name"
                onChange={(e) => {
                  const name = e.target.value;
                  cmd.liveEdit('Rename', (d) => updateObjects(d, [single.id], (o) => ({ ...o, name })));
                }}
              />
            ) : (
              <strong>{objs.length} objects</strong>
            )}
          </div>
          {single?.sticker ? (
            <StickerSection obj={single} />
          ) : (
            <>
              {all && <TransformSection objs={objs} />}
              <FillSection objs={objs} />
              <StrokeSection objs={objs} />
              <PathSection objs={objs} />
            </>
          )}
          {single && <DrawAnimObjectSection obj={single} />}
        </>
      )}
    </div>
  );
}
