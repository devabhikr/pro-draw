/** Animated stickers: pick one to put on the picture (then drag it, resize it, turn it). */
import { useEffect, useState } from 'react';
import { STICKERS, stickerBody } from '@/engine/theme/stickers';
import { Dialog, closeDialog } from './Dialogs';
import { StickerEditor } from './StickerEditor';
import * as cmd from '@/app/commands';

/** Seconds since the dialog opened, so the previews move. */
function useClock(): number {
  const [t, setT] = useState(0);
  useEffect(() => {
    const t0 = performance.now();
    const id = setInterval(() => setT((performance.now() - t0) / 1000), 66);
    return () => clearInterval(id);
  }, []);
  return t;
}

export function StickerDialog() {
  const t = useClock();
  const [appear, setAppear] = useState<'done' | 'start'>('done');
  return (
    <Dialog
      title="Moving stickers"
      footer={
        <button type="button" className="btn" onClick={closeDialog}>
          Close
        </button>
      }
    >
      <p className="note">Tap a sticker to put it on the picture. Then drag it to move it, and pull its corners to make it bigger or turn it. The stickers on your picture can be changed here too, at the bottom.</p>
      <div className="seg" role="radiogroup" aria-label="When it shows">
        <button type="button" className={appear === 'done' ? 'active' : ''} onClick={() => setAppear('done')}>
          Show when the picture is done
        </button>
        <button type="button" className={appear === 'start' ? 'active' : ''} onClick={() => setAppear('start')}>
          Show from the start
        </button>
      </div>
      <div className="sticker-grid">
        {STICKERS.map((s, i) => (
          <button
            key={`${s.kind}-${s.variant}`}
            type="button"
            className="sticker-card"
            data-testid={`sticker-${s.kind}-${s.variant}`}
            title={s.name}
            onClick={() => {
              cmd.addSticker(s, appear);
              closeDialog();
            }}
          >
            <svg viewBox="-60 -60 120 120" width="64" height="64" aria-hidden dangerouslySetInnerHTML={{ __html: stickerBody({ kind: s.kind, variant: s.variant }, t, i / STICKERS.length) }} />
            <span>{s.name}</span>
          </button>
        ))}
      </div>
      <StickerEditor />
    </Dialog>
  );
}
