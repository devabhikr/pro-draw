/**
 * Real brush panel (its own button, separate from Theme): switch the p5.brush
 * look on or off for the draw & colour animation and video, and pick what
 * draws the lines and what colours the shapes. Off by default; the normal pen
 * and brush stay exactly as they are.
 */
import { useEffect, useState } from 'react';
import type { RealBrushSettings } from '@/types/document';
import { useDocument } from '@/stores/hooks';
import { DEFAULT_REAL_BRUSH } from '@/engine/animation/realBrushArt';
import { themeOf } from '@/engine/theme/theme';
import { play } from '@/engine/animation/playback';
import { paintRealBrush, realBrushPending, realBrushSupported } from '@/services/realBrush';
import * as cmd from '@/app/commands';
import { closeDialog, Dialog } from './Dialogs';

const LINES: [RealBrushSettings['lines'], string][] = [
  ['pencil', 'Pencil'],
  ['charcoal', 'Charcoal'],
  ['marker', 'Marker'],
  ['pen', 'Ink pen'],
  ['off', 'Normal line'],
];
const COLOURS: [RealBrushSettings['colours'], string][] = [
  ['watercolour', 'Watercolour'],
  ['pencil', 'Colour pencil'],
  ['off', 'Normal colour'],
];

function Choice<T extends string>({ items, value, onPick, testid }: { items: [T, string][]; value: T; onPick: (v: T) => void; testid: string }) {
  return (
    <div className="theme-choices text" data-testid={testid}>
      {items.map(([v, label]) => (
        <button key={v} type="button" className={`theme-card ${v === value ? 'active' : ''}`} aria-pressed={v === value} onClick={() => onPick(v)} data-value={v}>
          <span className="theme-label">{label}</span>
        </button>
      ))}
    </div>
  );
}

export function RealBrushDialog() {
  const doc = useDocument((s) => s.doc);
  const rb = { ...DEFAULT_REAL_BRUSH, ...themeOf(doc).realBrush };
  const supported = realBrushSupported();
  const [progress, setProgress] = useState<string | null>(null);
  const set = (patch: Partial<RealBrushSettings>) => cmd.setTheme({ realBrush: { ...rb, ...patch } });

  // Paint the pictures now, so playing starts with them ready.
  useEffect(() => {
    if (!rb.on || !supported) return setProgress(null);
    const total = realBrushPending(doc);
    if (!total) return setProgress(null);
    let live = true;
    setProgress(`Painting 0 of ${total}…`);
    paintRealBrush(doc, (d, n) => live && setProgress(d < n ? `Painting ${d} of ${n}…` : null))
      .then(() => live && setProgress(null))
      .catch(() => live && setProgress('The real brush could not paint here. The normal pen and brush are used.'));
    return () => {
      live = false;
    };
  }, [doc, rb.on, supported]);

  return (
    <Dialog
      title="Real brush"
      wide
      footer={
        <>
          <button
            type="button"
            className="btn"
            onClick={() => {
              closeDialog();
              play();
            }}
          >
            Close and play
          </button>
          <button type="button" className="btn primary" onClick={closeDialog}>
            Done
          </button>
        </>
      }
    >
      <p className="muted small">
        Lines and colours that look hand-made: real pencil, charcoal, marker, watercolour. It changes the drawing animation and the video only. Switch it off to go back to the normal pen and brush.
      </p>
      {!supported && <p className="note warn small">This browser cannot run the real brush (it needs WebGL2). The normal pen and brush are used.</p>}
      <label className="check" data-testid="rb-on">
        <input type="checkbox" checked={rb.on} onChange={(e) => set({ on: e.target.checked })} /> Use the real brush
      </label>
      {rb.on && (
        <>
          <h3 className="audio-h">Lines with</h3>
          <Choice testid="rb-lines" items={LINES} value={rb.lines} onPick={(lines) => set({ lines })} />
          <h3 className="audio-h">Colour with</h3>
          <Choice testid="rb-colours" items={COLOURS} value={rb.colours} onPick={(colours) => set({ colours })} />
          {progress && (
            <p className="muted small" data-testid="rb-progress">
              {progress}
            </p>
          )}
        </>
      )}
      <p className="muted small">Made with p5.brush (free, MIT licence). It is part of the app, so it works offline.</p>
    </Dialog>
  );
}
