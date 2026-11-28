/** Layer panel: add / rename / duplicate / delete / hide / lock / reorder (drag & drop) / opacity, plus per-layer object lists. */
import { useState } from 'react';
import { useDocument, useSelection } from '@/stores/hooks';
import { selectionStore } from '@/stores/selectionStore';
import { updateObject } from '@/engine/document/mutations';
import { documentStore } from '@/stores/documentStore';
import { Icon } from '../common/Icon';
import { IconButton, Section, Slider } from '../common/Fields';
import * as cmd from '@/app/commands';

function ObjectRow({ id }: { id: string }) {
  const o = useDocument((s) => s.doc.objects[id]);
  const selected = useSelection((s) => s.objectIds.includes(id));
  if (!o) return null;
  const swatch = o.fill.kind === 'solid' ? o.fill.color : o.fill.kind === 'none' ? 'transparent' : o.fill.kind === 'linear' || o.fill.kind === 'radial' ? `linear-gradient(90deg, ${o.fill.stops.map((s) => s.color).join(',')})` : '#999';
  const toggle = (key: 'visible' | 'locked') => documentStore.getState().apply(key === 'visible' ? 'Toggle visibility' : 'Toggle lock', (d) => updateObject(d, id, (x) => ({ ...x, [key]: !x[key] })));
  return (
    <div
      className={`object-row ${selected ? 'selected' : ''} ${o.visible ? '' : 'hidden'}`}
      onClick={(e) => (e.shiftKey ? selectionStore.getState().toggleObject(id) : selectionStore.getState().setObjects([id]))}
    >
      <span className="obj-swatch" style={{ background: swatch, borderColor: o.stroke.paint.kind === 'solid' ? o.stroke.paint.color : 'transparent' }} />
      <span className="obj-name">{o.name}</span>
      {!o.geometry.closed && <span className="tag">open</span>}
      <button type="button" className="mini" title={o.visible ? 'Hide' : 'Show'} onClick={(e) => (e.stopPropagation(), toggle('visible'))}>
        <Icon name={o.visible ? 'eye' : 'eyeOff'} size={13} />
      </button>
      <button type="button" className="mini" title={o.locked ? 'Unlock' : 'Lock'} onClick={(e) => (e.stopPropagation(), toggle('locked'))}>
        <Icon name={o.locked ? 'lock' : 'unlock'} size={13} />
      </button>
    </div>
  );
}

function LayerRow({ id, index, dragState }: { id: string; index: number; dragState: [string | null, (v: string | null) => void] }) {
  const layer = useDocument((s) => s.doc.layers[id]);
  const active = useSelection((s) => s.activeLayerId === id);
  const [editing, setEditing] = useState(false);
  const [expanded, setExpanded] = useState(true);
  const [dragId, setDragId] = dragState;
  const [over, setOver] = useState<'above' | 'below' | null>(null);
  if (!layer) return null;
  const rename = (name: string) => {
    setEditing(false);
    if (name.trim() && name !== layer.name) cmd.setLayer(id, { name: name.trim() }, 'Rename layer');
  };
  return (
    <div className="layer-block">
      <div
        className={`layer-row ${active ? 'active' : ''} ${over ? `drop-${over}` : ''} ${dragId === id ? 'dragging' : ''}`}
        draggable={!editing}
        onDragStart={(e) => {
          setDragId(id);
          e.dataTransfer.effectAllowed = 'move';
          e.dataTransfer.setData('text/plain', id);
        }}
        onDragEnd={() => setDragId(null)}
        onDragOver={(e) => {
          if (!dragId || dragId === id) return;
          e.preventDefault();
          const r = e.currentTarget.getBoundingClientRect();
          setOver(e.clientY < r.top + r.height / 2 ? 'above' : 'below');
        }}
        onDragLeave={() => setOver(null)}
        onDrop={(e) => {
          e.preventDefault();
          const src = dragId;
          setOver(null);
          setDragId(null);
          if (!src || src === id) return;
          // List is displayed top → bottom, layerOrder is bottom → top.
          const order = documentStore.getState().doc.layerOrder.filter((x) => x !== src);
          const targetIdx = order.indexOf(id);
          cmd.moveLayerTo(src, over === 'above' ? targetIdx + 1 : targetIdx);
        }}
        onClick={() => selectionStore.getState().setActiveLayer(id)}
        onDoubleClick={() => setEditing(true)}
      >
        <button type="button" className="mini" onClick={(e) => (e.stopPropagation(), setExpanded(!expanded))} title={expanded ? 'Collapse' : 'Expand'}>
          <Icon name={expanded ? 'chevronDown' : 'chevronRight'} size={12} />
        </button>
        <Icon name={layer.type === 'vector' ? 'vector' : layer.type === 'raster' ? 'brush' : layer.type === 'mask' ? 'reveal' : layer.type === 'reference' ? 'image' : 'layers'} size={14} className="layer-type" />
        {editing ? (
          <input
            autoFocus
            defaultValue={layer.name}
            onBlur={(e) => rename(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === 'Enter') rename(e.currentTarget.value);
              if (e.key === 'Escape') setEditing(false);
            }}
            onClick={(e) => e.stopPropagation()}
          />
        ) : (
          <span className="layer-name" title="Double-click to rename">
            {layer.name}
          </span>
        )}
        <span className="count">{layer.type === 'vector' ? layer.objectIds.length : ''}</span>
        <button type="button" className="mini" title={layer.visible ? 'Hide layer' : 'Show layer'} onClick={(e) => (e.stopPropagation(), cmd.setLayer(id, { visible: !layer.visible }, 'Toggle layer visibility'))}>
          <Icon name={layer.visible ? 'eye' : 'eyeOff'} size={14} />
        </button>
        <button type="button" className="mini" title={layer.locked ? 'Unlock layer' : 'Lock layer'} onClick={(e) => (e.stopPropagation(), cmd.setLayer(id, { locked: !layer.locked }, 'Toggle layer lock'))}>
          <Icon name={layer.locked ? 'lock' : 'unlock'} size={14} />
        </button>
      </div>
      {expanded && layer.objectIds.length > 0 && (
        <div className="object-list">
          {[...layer.objectIds].reverse().map((oid) => (
            <ObjectRow key={oid} id={oid} />
          ))}
        </div>
      )}
      {void index}
    </div>
  );
}

export function LayerPanel() {
  const order = useDocument((s) => s.doc.layerOrder);
  const activeId = useSelection((s) => s.activeLayerId);
  const active = useDocument((s) => s.doc.layers[activeId]);
  const dragState = useState<string | null>(null);
  const idx = order.indexOf(activeId);
  return (
    <Section
      id="layers"
      title="Layers"
      actions={
        <>
          <IconButton icon="plus" title="Add vector layer" onClick={cmd.addVectorLayer} size={14} />
          <IconButton icon="brush" title="Add painting layer" onClick={cmd.addPaintingLayer} size={14} />
          <IconButton icon="reveal" title="Add reveal cover (for reveal animations)" onClick={cmd.addRevealCover} size={14} />
          <IconButton icon="copy" title="Duplicate layer" onClick={() => cmd.duplicateLayer(activeId)} size={14} />
          <IconButton icon="up" title="Move layer up" disabled={idx >= order.length - 1} onClick={() => cmd.moveLayerBy(activeId, 1)} size={14} />
          <IconButton icon="down" title="Move layer down" disabled={idx <= 0} onClick={() => cmd.moveLayerBy(activeId, -1)} size={14} />
          <IconButton icon="merge" title="Merge down into the layer below" disabled={idx <= 0} onClick={() => void cmd.mergeDown()} size={14} />
          <IconButton icon="trash" title="Delete layer" disabled={order.length <= 1} onClick={() => cmd.deleteLayer(activeId)} size={14} />
        </>
      }
    >
      <div className="layer-list">
        {[...order].reverse().map((id, i) => (
          <LayerRow key={id} id={id} index={i} dragState={dragState} />
        ))}
      </div>
      {active?.type === 'raster' && (
        <button type="button" className="btn small" onClick={() => cmd.clearPaintingLayer(activeId)}>
          Clear painting layer
        </button>
      )}
      {(active?.type === 'reference' || active?.type === 'raster') && (
        <button type="button" className="btn small" onClick={cmd.openTraceDialog}>
          Trace image…
        </button>
      )}
      {active?.type === 'mask' && active.reveal && (
        <button type="button" className="btn small" disabled={!active.reveal.strokes.length} onClick={() => cmd.resetReveal(activeId)}>
          Reset reveal ({active.reveal.strokes.length} stroke{active.reveal.strokes.length === 1 ? '' : 's'})
        </button>
      )}
      {active && (
        <Slider label="Layer opacity" suffix="%" value={Math.round(active.opacity * 100)} onChange={(v) => cmd.liveEdit('Layer opacity', (d) => ({ ...d, layers: { ...d.layers, [activeId]: { ...d.layers[activeId], opacity: v / 100 } } }))} />
      )}
    </Section>
  );
}
