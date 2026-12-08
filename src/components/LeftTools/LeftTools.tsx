import { useAllTools, useTool } from '@/stores/hooks';
import type { ToolId } from '@/stores/toolStore';
import { colorOfPaint, toolStore } from '@/stores/toolStore';
import { TOOLS, TOOL_ORDER } from '@/engine/tools/registry';
import { Icon } from '../common/Icon';

/** Current fill / stroke swatches (style used for new shapes). */
function StyleSwatches() {
  const fill = useTool((s) => s.fill);
  const stroke = useTool((s) => s.stroke);
  const fillColor = colorOfPaint(fill, '#ffffff');
  const strokeColor = colorOfPaint(stroke.paint, '#000000');
  const swap = () => {
    const t = toolStore.getState();
    toolStore.setState({
      fill: t.stroke.paint.kind === 'none' ? { kind: 'none' } : { kind: 'solid', color: colorOfPaint(t.stroke.paint) },
      stroke: { ...t.stroke, paint: t.fill.kind === 'none' ? { kind: 'none' } : { kind: 'solid', color: colorOfPaint(t.fill) } },
    });
  };
  return (
    <div className="style-swatches">
      <label className={`swatch fill ${fill.kind === 'none' ? 'none' : ''}`} title="Fill colour for new shapes" style={{ background: fill.kind === 'none' ? undefined : fillColor }}>
        <input type="color" value={fillColor} onChange={(e) => toolStore.setState({ fill: { kind: 'solid', color: e.target.value } })} />
      </label>
      <label className={`swatch stroke ${stroke.paint.kind === 'none' ? 'none' : ''}`} title="Stroke colour for new shapes" style={{ borderColor: stroke.paint.kind === 'none' ? undefined : strokeColor }}>
        <input type="color" value={strokeColor} onChange={(e) => toolStore.setState({ stroke: { ...toolStore.getState().stroke, paint: { kind: 'solid', color: e.target.value } } })} />
      </label>
      <button type="button" className="swap" title="Swap fill and stroke (X)" onClick={swap}>
        <Icon name="swap" size={12} />
      </button>
      <button
        type="button"
        className="no-fill"
        title="No fill for new shapes"
        onClick={() => toolStore.setState({ fill: toolStore.getState().fill.kind === 'none' ? { kind: 'solid', color: '#ffcc4d' } : { kind: 'none' } })}
      >
        ⊘
      </button>
    </div>
  );
}

/** Tools hidden while "All tools" is off: a draw-and-colour video does not use them. The hand (move the canvas) always shows. */
export const EXTRA_TOOLS: ReadonlySet<ToolId> = new Set<ToolId>(['move', 'pencil', 'brush', 'eraser', 'reveal', 'gradient', 'eyedropper']);

export function LeftTools() {
  const active = useTool((s) => s.active);
  const all = useAllTools();
  return (
    <nav className="left-tools" aria-label="Tools">
      {TOOL_ORDER.map(({ id, key }, i) => {
        const t = TOOLS[id];
        if (!all && EXTRA_TOOLS.has(id) && active !== id) return null;
        const sep = all && (i === 5 || i === 10 || i === 14);
        return (
          <div key={id} className="tool-slot">
            {sep && <div className="tool-sep" />}
            <button
              type="button"
              className={`tool-btn ${active === id ? 'active' : ''} ${t.comingIn ? 'later' : ''}`}
              title={`${t.label} (${key})${t.comingIn ? ` — coming in ${t.comingIn}` : ''}\n${t.hint}`}
              aria-label={t.label}
              aria-pressed={active === id}
              onClick={() => toolStore.getState().setActive(id)}
            >
              <Icon name={id} size={20} />
              {t.comingIn && <span className="later-dot" />}
            </button>
          </div>
        );
      })}
      {all && <div className="tool-sep" />}
      {all && <StyleSwatches />}
    </nav>
  );
}
