/** Layer panel: add / rename / duplicate / delete / hide / lock / reorder (drag & drop) / opacity, plus per-layer object lists. */
import { useState } from 'react';
import { useAllTools, useDocument, useSelection } from '@/stores/hooks';
import { selectionStore } from '@/stores/selectionStore';
import { updateObject } from '@/engine/document/mutations';
import { documentStore } from '@/stores/documentStore';
import { Icon } from '../common/Icon';
import { IconButton, Section, Slider } from '../common/Fields';
import * as cmd from '@/app/commands';
import { isGroup } from '@/engine/document/groups';
import { colorOfPaint } from '@/stores/toolStore';
import { drawOrder } from '@/engine/animation/drawAnim';

function ObjectRow({ id, num }: { id: string; num?: number }) {
  const o = useDocument((s) => s.doc.objects[id]);
  const selected = useSelection((s) => s.objectIds.includes(id));
  if (!o) return null;
  const swatch = o.fill.kind === 'none' ? 'transparent' : o.fill.kind === 'linear' || o.fill.kind === 'radial' ? `linear-gradient(90deg, ${o.fill.stops.map((s) => s.color).join(',')})` : o.fill.kind === 'image' ? `center / cover url(${o.fill.src})` : colorOfPaint(o.fill, '#999999');
  const toggle = (key: 'visible' | 'locked') => documentStore.getState().apply(key === 'visible' ? 'Toggle visibility' : 'Toggle lock', (d) => updateObject(d, id, (x) => ({ ...x, [key]: !x[key] })));
  return (
    <div
      className={`object-row ${selected ? 'selected' : ''} ${o.visible ? '' : 'hidden'}`}
      onClick={(e) => (e.shiftKey ? selectionStore.getState().toggleObject(id) : selectionStore.getState().setObjects([id]))}
    >
      {num !== undefined && (
        <span className="order-num obj-num" title={`Drawn ${num}${num === 1 ? 'st' : num === 2 ? 'nd' : num === 3 ? 'rd' : 'th'} (same number as the Order list)`}>
          {num}
        </span>
      )}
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

function LayerRow({ id, dragState, collapsed }: { id: string; dragState: [string | null, (v: string | null) => void]; collapsed: [Set<string>, (id: string) => void] }) {
  const layer = useDocument((s) => s.doc.layers[id]);
  const active = useSelection((s) => s.activeLayerId === id);
  const [editing, setEditing] = useState(false);
  const [expandedObjects, setExpandedObjects] = useState(true);
  const [dragId, setDragId] = dragState;
  const group = isGroup(layer);
  const parent = useDocument((s) => (layer?.parentId ? s.doc.layers[layer.parentId] : undefined));
  const memberCount = useDocument((s) => (group ? s.doc.layerOrder.filter((x) => s.doc.layers[x]?.parentId === id).length : 0));
  const [closed, toggleClosed] = collapsed;
  const expanded = group ? !closed.has(id) : expandedObjects;
  const setExpanded = (v: boolean) => (group ? toggleClosed(id) : setExpandedObjects(v));
  const [over, setOver] = useState<'above' | 'below' | null>(null);
  // Drawing order number of each shape (same as the Order list in Draw & colour animation).
  const nums = useDocument((s) => {
    const l = s.doc.layers[id];
    return l?.drawAnim ? drawOrder(s.doc, l as typeof l & { drawAnim: NonNullable<typeof l.drawAnim> }).join(',') : '';
  });
  const numOf = new Map(nums ? nums.split(',').map((oid, i) => [oid, i + 1] as const) : []);
  if (!layer || (parent && closed.has(parent.id))) return null;
  const rename = (name: string) => {
    setEditing(false);
    if (name.trim() && name !== layer.name) cmd.setLayer(id, { name: name.trim() }, 'Rename layer');
  };
  return (
    <div className={`layer-block ${parent ? 'in-group' : ''}`}>
      <div
        data-layer-row={id}
        className={`layer-row ${group ? 'group' : ''} ${parent && !parent.visible ? 'dimmed' : ''} ${active ? 'active' : ''} ${over ? `drop-${over}` : ''} ${dragId === id ? 'dragging' : ''}`}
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
          cmd.dropLayerOn(src, id, over ?? 'above');
        }}
        onClick={() => selectionStore.getState().setActiveLayer(id)}
        onDoubleClick={() => setEditing(true)}
      >
        <button type="button" className="mini" onClick={(e) => (e.stopPropagation(), setExpanded(!expanded))} title={expanded ? 'Collapse' : 'Expand'}>
          <Icon name={expanded ? 'chevronDown' : 'chevronRight'} size={12} />
        </button>
        <Icon name={group ? 'group' : layer.type === 'vector' ? 'vector' : layer.type === 'raster' ? 'brush' : layer.type === 'mask' ? 'reveal' : layer.type === 'reference' ? 'image' : 'layers'} size={14} className="layer-type" />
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
        <span className="count" title={group ? 'Layers in this group' : undefined}>{group ? memberCount : layer.type === 'vector' ? layer.objectIds.length : ''}</span>
        <button type="button" className="mini" title={layer.visible ? (group ? 'Hide group' : 'Hide layer') : group ? 'Show group' : 'Show layer'} onClick={(e) => (e.stopPropagation(), cmd.setLayer(id, { visible: !layer.visible }, 'Toggle layer visibility'))}>
          <Icon name={layer.visible ? 'eye' : 'eyeOff'} size={14} />
        </button>
        <button type="button" className="mini" title={layer.locked ? (group ? 'Unlock group' : 'Unlock layer') : group ? 'Lock group' : 'Lock layer'} onClick={(e) => (e.stopPropagation(), cmd.setLayer(id, { locked: !layer.locked }, 'Toggle layer lock'))}>
          <Icon name={layer.locked ? 'lock' : 'unlock'} size={14} />
        </button>
      </div>
      {!group && expanded && layer.objectIds.length > 0 && (
        <div className="object-list">
          {[...layer.objectIds].reverse().map((oid) => (
            <ObjectRow key={oid} id={oid} num={numOf.get(oid)} />
          ))}
        </div>
      )}
    </div>
  );
}

export function LayerPanel() {
  const order = useDocument((s) => s.doc.layerOrder);
  const activeId = useSelection((s) => s.activeLayerId);
  const active = useDocument((s) => s.doc.layers[activeId]);
  const dragState = useState<string | null>(null);
  const [closed, setClosed] = useState<Set<string>>(() => new Set());
  const toggleClosed = (gid: string) => setClosed((c) => { const n = new Set(c); if (n.has(gid)) n.delete(gid); else n.add(gid); return n; });
  const top = useDocument((s) => s.doc.layerOrder[s.doc.layerOrder.length - 1]);
  const bottom = useDocument((s) => s.doc.layerOrder[0]);
  // Lowest position of the active layer's block (a group sits above its layers).
  const blockLow = useDocument((s) => s.doc.layerOrder.findIndex((x) => x === activeId || s.doc.layers[x]?.parentId === activeId));
  const group = isGroup(active);
  const all = useAllTools();
  return (
    <Section
      id="layers"
      title="Layers"
      actions={
        <>
          <IconButton icon="plus" title="Add vector layer" onClick={cmd.addVectorLayer} size={14} />
          {all && <IconButton icon="brush" title="Add painting layer" onClick={cmd.addPaintingLayer} size={14} />}
          {all && <IconButton icon="reveal" title="Add reveal cover (for reveal animations)" onClick={cmd.addRevealCover} size={14} />}
          {all && <IconButton icon="copy" title="Duplicate layer" onClick={() => cmd.duplicateLayer(activeId)} size={14} />}
          {all && <IconButton icon="group" title={group ? 'Ungroup (keep the layers)' : 'Put this layer in a new group'} disabled={!active || (!group && !!active.parentId)} onClick={() => (group ? cmd.ungroupLayer(activeId) : cmd.groupLayer(activeId))} size={14} />}
          <IconButton icon="up" title="Move layer up" disabled={activeId === top} onClick={() => cmd.moveLayerBy(activeId, 1)} size={14} />
          <IconButton icon="down" title="Move layer down" disabled={blockLow <= 0} onClick={() => cmd.moveLayerBy(activeId, -1)} size={14} />
          {all && <IconButton icon="merge" title="Merge down into the layer below" disabled={activeId === bottom || group} onClick={() => void cmd.mergeDown()} size={14} />}
          <IconButton icon="trash" title={group ? 'Delete group and its layers' : 'Delete layer'} disabled={order.length <= 1} onClick={() => cmd.deleteLayer(activeId)} size={14} />
        </>
      }
    >
      <div className="layer-list">
        {[...order].reverse().map((id) => (
          <LayerRow key={id} id={id} dragState={dragState} collapsed={[closed, toggleClosed]} />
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
      {(active?.type === 'reference' || active?.type === 'raster') && (
        <button type="button" className="btn small" onClick={() => cmd.openDialog('painter')}>
          Paint like a painter…
        </button>
      )}
      {active?.type === 'mask' && active.reveal && (
        <button type="button" className="btn small" disabled={!active.reveal.strokes.length} onClick={() => cmd.resetReveal(activeId)}>
          Reset reveal ({active.reveal.strokes.length} stroke{active.reveal.strokes.length === 1 ? '' : 's'})
        </button>
      )}
      {group && (
        <button type="button" className="btn small" onClick={() => cmd.ungroupLayer(activeId)}>
          Ungroup
        </button>
      )}
      {active && (all || active.opacity < 1) && (
        <Slider label={group ? 'Group opacity' : 'Layer opacity'} suffix="%" value={Math.round(active.opacity * 100)} onChange={(v) => cmd.liveEdit('Layer opacity', (d) => ({ ...d, layers: { ...d.layers, [activeId]: { ...d.layers[activeId], opacity: v / 100 } } }))} />
      )}
    </Section>
  );
}
