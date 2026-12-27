/** "Paint like a painter": pick the picture, tap the eyes and lips when it is a face, make the video. */
import { useEffect, useRef, useState, type PointerEvent } from 'react';
import type { Vec2 } from '@/types/document';
import { documentStore } from '@/stores/documentStore';
import { useDocument } from '@/stores/hooks';
import { painterPicture, painterPictureFromFile, preparePainting } from '@/services/painter';
import { painterSeconds, showOf } from '@/engine/painter/show';
import { play, stop } from '@/engine/animation/playback';
import * as cmd from '@/app/commands';
import { Dialog, closeDialog } from './Dialogs';

const PAGES = [
  { id: 'same', name: 'Same as now', size: null },
  { id: 'tall', name: 'Tall (Shorts)', size: { width: 1080, height: 1920 } },
  { id: 'wide', name: 'Wide (YouTube)', size: { width: 1920, height: 1080 } },
] as const;

export function PainterDialog() {
  const on = useDocument((s) => s.doc.painter);
  const [src, setSrc] = useState<string | null>(on?.src ?? null);
  const [eyes, setEyes] = useState<Vec2[]>(on?.eyes ?? []);
  const [lips, setLips] = useState<Vec2 | null>(on?.lips ?? null);
  const [pots, setPots] = useState(on?.pots !== false);
  const [auto, setAuto] = useState(!on);
  const [seconds, setSeconds] = useState(Math.round(on?.seconds ?? 60));
  const [pageId, setPageId] = useState<(typeof PAGES)[number]['id']>('same');
  const [busy, setBusy] = useState<number | null>(null);
  const [error, setError] = useState<string | null>(null);
  const open = useRef(true);
  const file = useRef<HTMLInputElement>(null);

  useEffect(() => {
    open.current = true;
    if (!on) setSrc(painterPicture(documentStore.getState().doc));
    return () => void (open.current = false);
    // Only when the box opens.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const pickFile = async (f: File | undefined) => {
    if (!f) return;
    setError(null);
    try {
      const next = await painterPictureFromFile(f);
      setSrc(next);
      setEyes([]);
      setLips(null);
    } catch (e) {
      setError((e as Error).message);
    }
  };

  const tap = (e: PointerEvent<HTMLDivElement>) => {
    if (busy !== null) return;
    const r = e.currentTarget.getBoundingClientRect();
    const p = { x: (e.clientX - r.left) / r.width, y: (e.clientY - r.top) / r.height };
    if (eyes.length < 2) return setEyes([...eyes, p]);
    if (!lips) return setLips(p);
    // All three are there: the nearest one moves.
    const far = (a: Vec2) => Math.hypot((a.x - p.x) * r.width, (a.y - p.y) * r.height);
    const all = [...eyes, lips].map(far);
    const i = all.indexOf(Math.min(...all));
    if (i === 2) setLips(p);
    else setEyes(eyes.map((q, k) => (k === i ? p : q)));
  };

  const make = async () => {
    if (!src) return;
    setError(null);
    setBusy(0);
    stop();
    try {
      const settings = { src, eyes, lips };
      const { plan } = await preparePainting(settings, (f) => open.current && setBusy(f));
      if (!open.current) return;
      const length = painterSeconds(showOf(plan, pots), auto ? 0 : seconds);
      cmd.setPainter({ ...settings, pots, seconds: length }, PAGES.find((p) => p.id === pageId)!.size);
      closeDialog();
      play();
    } catch (e) {
      if (!open.current) return;
      setError((e as Error).message);
      setBusy(null);
    }
  };

  const ask = !eyes.length ? 'Is it a face? Tap one eye, then the other eye, then the lips. No face? Skip this.' : eyes.length < 2 ? 'Now tap the other eye.' : !lips ? 'Now tap the lips.' : 'Good. Tap again to move a mark.';
  return (
    <Dialog
      title="Paint like a painter"
      footer={
        <>
          {on && (
            <button
              type="button"
              className="btn"
              data-testid="painter-off"
              disabled={busy !== null}
              onClick={() => {
                stop();
                cmd.removePainter();
                closeDialog();
              }}
            >
              Turn off
            </button>
          )}
          <button type="button" className="btn primary" data-testid="painter-make" disabled={!src || busy !== null} onClick={() => void make()}>
            {busy !== null ? `Planning the strokes… ${Math.round(busy * 100)}%` : 'Make and play'}
          </button>
        </>
      }
    >
      <p className="note">The brush paints your picture with colour only. Big parts come first, small parts next, and the dark lines last. Your traced drawing stays safe, and you can turn this off any time.</p>
      {src ? (
        <>
          <p className="painter-ask" data-testid="painter-ask">
            {ask}
          </p>
          <div className="painter-pick">
            <div className="painter-picture" data-testid="painter-picture" onPointerDown={tap}>
              <img src={src} alt="Picture to paint" draggable={false} />
              {[...eyes.map((p, i) => ({ p, name: `Eye ${i + 1}` })), ...(lips ? [{ p: lips, name: 'Lips' }] : [])].map(({ p, name }) => (
                <span key={name} className="painter-mark" style={{ left: `${p.x * 100}%`, top: `${p.y * 100}%` }}>
                  <b>{name}</b>
                </span>
              ))}
            </div>
          </div>
        </>
      ) : (
        <p className="painter-ask">Pick a coloured picture first.</p>
      )}
      <div className="row wrap">
        <button type="button" className="btn small" disabled={busy !== null} onClick={() => file.current?.click()}>
          {src ? 'Use another picture…' : 'Pick a picture…'}
        </button>
        {eyes.length > 0 && (
          <button
            type="button"
            className="btn small"
            data-testid="painter-clear"
            disabled={busy !== null}
            onClick={() => {
              setEyes([]);
              setLips(null);
            }}
          >
            Clear marks
          </button>
        )}
        <input ref={file} type="file" accept="image/*" hidden data-testid="painter-file" onChange={(e) => (void pickFile(e.target.files?.[0]), (e.target.value = ''))} />
      </div>
      <div className="row wrap painter-pages" role="radiogroup" aria-label="Page shape">
        <span className="small">Page</span>
        {PAGES.map((p) => (
          <button key={p.id} type="button" role="radio" aria-checked={pageId === p.id} className={`btn small ${pageId === p.id ? 'active' : ''}`} data-testid={`painter-page-${p.id}`} onClick={() => setPageId(p.id)}>
            {p.name}
          </button>
        ))}
      </div>
      <label className="check small">
        <input type="checkbox" checked={pots} data-testid="painter-pots" onChange={(e) => setPots(e.target.checked)} /> Show the paint pots
      </label>
      <label className="check small">
        <input type="checkbox" checked={auto} data-testid="painter-auto" onChange={(e) => setAuto(e.target.checked)} /> Pick the video length for me (up to 2 minutes)
      </label>
      {!auto && (
        <label className="row small">
          Video length
          <input type="range" min={15} max={240} step={5} value={seconds} data-testid="painter-seconds" onChange={(e) => setSeconds(Number(e.target.value))} style={{ flex: 1 }} />
          {seconds} s
        </label>
      )}
      {error && <p className="note error">{error}</p>}
    </Dialog>
  );
}
