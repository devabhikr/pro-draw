/** Text dialog for the Text tool: type, pick a font, and the letters are added as editable shapes. */
import { layerLocked, layerShown } from '@/engine/document/groups';
import { useState } from 'react';
import { useUi } from '@/stores/hooks';
import { toolStore, colorOfPaint } from '@/stores/toolStore';
import { documentStore } from '@/stores/documentStore';
import { selectionStore } from '@/stores/selectionStore';
import { toast } from '@/stores/uiStore';
import { addLayer } from '@/engine/document/mutations';
import { createLayer } from '@/services/projectService';
import { addTextShapes, FONTS, type TextOptions } from '@/services/textService';
import { ColorField, NumberField, Select } from '../common/Fields';
import { Dialog, closeDialog } from './Dialogs';

let last: Omit<TextOptions, 'text' | 'color'> = { font: FONTS[0].value, size: 120, bold: true, italic: false, align: 'left', lineHeight: 1.2 };

/** The active vector layer, else the topmost vector layer, else a new one. */
function textLayer(): string | null {
  const d = documentStore.getState().doc;
  const active = d.layers[selectionStore.getState().activeLayerId];
  const ok = (id: string) => d.layers[id]?.type === 'vector' && !layerLocked(d, d.layers[id]) && layerShown(d, d.layers[id]);
  if (active && ok(active.id)) return active.id;
  const top = [...d.layerOrder].reverse().find(ok);
  if (top) return top;
  const l = createLayer('Text', 'vector');
  documentStore.getState().apply('Add layer', (x) => addLayer(x, l));
  selectionStore.getState().setActiveLayer(l.id);
  return l.id;
}

export function TextDialog() {
  const at = useUi((s) => s.textAt);
  const [text, setText] = useState('');
  const [o, setO] = useState(last);
  const [color, setColor] = useState(() => colorOfPaint(toolStore.getState().fill, '#1d1d24'));
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const set = (p: Partial<typeof o>) => setO((x) => ({ ...x, ...p }));
  const add = async () => {
    if (!at || !text.trim()) return;
    const layerId = textLayer();
    if (!layerId) return;
    setBusy(true);
    setError(null);
    try {
      last = o;
      const ids = await addTextShapes({ ...o, text, color }, at, layerId);
      toast(`Added text as ${ids.length} editable shape${ids.length === 1 ? '' : 's'}.`, 'success');
      closeDialog();
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setBusy(false);
    }
  };
  return (
    <Dialog
      title="Add text"
      footer={
        <>
          <button type="button" className="btn" onClick={closeDialog}>
            Cancel
          </button>
          <button type="button" className="btn primary" disabled={busy || !text.trim()} onClick={add} data-testid="add-text">
            {busy ? 'Adding…' : 'Add text'}
          </button>
        </>
      }
    >
      <textarea
        className="text-input"
        autoFocus
        rows={3}
        value={text}
        placeholder="Type your text…"
        onChange={(e) => setText(e.target.value)}
        onKeyDown={(e) => {
          if (e.key === 'Enter' && (e.ctrlKey || e.metaKey)) void add();
          e.stopPropagation();
        }}
        style={{ fontFamily: o.font, fontWeight: o.bold ? 700 : 400, fontStyle: o.italic ? 'italic' : undefined }}
      />
      <Select label="Font" value={o.font} options={FONTS} onChange={(v) => set({ font: v })} />
      <div className="row">
        <NumberField label="Size" value={o.size} min={8} max={1000} precision={0} suffix="px" onChange={(v) => set({ size: v })} />
        <ColorField label="Colour" value={color} onChange={setColor} />
      </div>
      <div className="row">
        <button type="button" className={`chip ${o.bold ? 'active' : ''}`} onClick={() => set({ bold: !o.bold })}>
          Bold
        </button>
        <button type="button" className={`chip ${o.italic ? 'active' : ''}`} onClick={() => set({ italic: !o.italic })}>
          Italic
        </button>
        <button type="button" className={`chip ${o.align === 'center' ? 'active' : ''}`} onClick={() => set({ align: o.align === 'center' ? 'left' : 'center' })}>
          Centre lines
        </button>
      </div>
      <p className="note">Letters become editable shapes: recolour them, edit their nodes, keyframe them, or let them draw themselves in a draw &amp; colour animation. Ctrl+Enter adds the text.</p>
      {error && <p className="error">{error}</p>}
    </Dialog>
  );
}
