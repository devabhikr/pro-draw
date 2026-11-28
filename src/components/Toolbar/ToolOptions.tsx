/** Context bar with options for the active tool. */
import { usePrefs, useSelection, useTool } from '@/stores/hooks';
import { toolStore } from '@/stores/toolStore';
import { prefsStore } from '@/stores/prefsStore';
import { TOOLS } from '@/engine/tools/registry';
import { finishPath } from '@/engine/tools/PenTool';
import type { ShapeKind } from '@/engine/paths/primitives';
import { NumberField } from '../common/Fields';
import { IconButton } from '../common/Fields';
import * as cmd from '@/app/commands';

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
  const tool = TOOLS[active];
  return (
    <div className="tool-options">
      <span className="tool-name">{tool.label}</span>
      {tool.comingIn && <span className="badge">Coming in {tool.comingIn}</span>}
      {active === 'shape' && <ShapeOptions />}
      {active === 'pen' && <PenOptions />}
      {active === 'node' && <NodeOptions />}
      <span className="tool-hint" title={tool.hint}>
        {status || tool.hint}
      </span>
      <div className="tb-spacer" />
      <IconButton icon="grid" title="Show grid (Ctrl+')" active={grid} onClick={() => prefsStore.getState().set({ showGrid: !grid })} />
      <button type="button" className={`chip ${snap ? 'active' : ''}`} title="Snap to grid (Ctrl+Shift+')" onClick={() => prefsStore.getState().set({ snapToGrid: !snap })}>
        Snap
      </button>
      <IconButton icon="ruler" title="Show rulers (Ctrl+R)" active={rulers} onClick={() => prefsStore.getState().set({ showRulers: !rulers })} />
    </div>
  );
}
