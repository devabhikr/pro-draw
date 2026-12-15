/**
 * Voice editor for your own voice file: the voice as a wave, with a coloured mark
 * where each line starts (and the step it goes on). Drag on the wave to pick a part,
 * then Cut / Copy; tap to set where Paste goes; drag a mark to move a line's start.
 * Works with a finger (phone) and a mouse (PC).
 */
import { useEffect, useRef, useState } from 'react';
import { audioContext } from '@/services/audio/audioPlayer';
import { copyPart, cutPart, moveMark, pastePart, trimEnds, wavePeaks, type EditedVoice } from '@/engine/story/voiceEdit';
import { Icon } from '../common/Icon';

const COLOURS = ['#ff6b6b', '#4dabf7', '#51cf66', '#fcc419', '#cc5de8', '#ff922b', '#22b8cf', '#f06595'];
const ZOOMS = [1, 2, 4, 8, 16, 32];
const H = 120;
const TAB = 18;

export const clock = (t: number) => {
  const m = Math.floor(t / 60);
  const s = t - m * 60;
  return `${m}:${s < 10 ? '0' : ''}${s.toFixed(1)}`;
};

/** What was copied, kept while the app is open (so you can paste it again later). */
let copied: Float32Array | null = null;

export function VoiceEditor({
  v,
  steps,
  onEdit,
  onUndo,
  canUndo,
}: {
  v: EditedVoice;
  /** Step index for each mark (-1: no step). */
  steps: number[];
  /** A new voice after an edit; `live` while a mark is being dragged (not an undo step yet). */
  onEdit: (v: EditedVoice, label: string, live?: boolean) => void;
  onUndo: () => void;
  canUndo: boolean;
}) {
  const wrap = useRef<HTMLDivElement>(null);
  const canvas = useRef<HTMLCanvasElement>(null);
  const [width, setWidth] = useState(320);
  const [zoom, setZoom] = useState(1);
  const [pos, setPos] = useState(0);
  const [sel, setSel] = useState<[number, number] | null>(null);
  const [cursor, setCursor] = useState(0);
  const [playAt, setPlayAt] = useState<number | null>(null);
  const [hasClip, setHasClip] = useState(!!copied);
  const stopRef = useRef<(() => void) | null>(null);
  const drag = useRef<{ kind: 'mark' | 'sel'; k: number; x0: number; t0: number; moved: boolean; start: EditedVoice } | null>(null);

  const dur = v.pcm.length / v.rate;
  const span = dur / zoom;
  const t0 = Math.max(0, Math.min(dur - span, pos * (dur - span)));
  const tx = (t: number) => ((t - t0) / span) * width;
  const xt = (x: number) => Math.max(0, Math.min(dur, t0 + (x / width) * span));

  useEffect(() => {
    const el = wrap.current;
    if (!el) return;
    const ro = new ResizeObserver(() => setWidth(Math.max(120, el.clientWidth)));
    ro.observe(el);
    return () => ro.disconnect();
  }, []);
  useEffect(() => () => stopRef.current?.(), []);
  // A shorter voice (after a cut) must not leave the cursor or the pick past its end.
  useEffect(() => {
    setCursor((c) => Math.min(c, dur));
    setSel((s) => (s && s[0] < dur ? [s[0], Math.min(s[1], dur)] : null));
  }, [dur]);

  // Draw the wave, the line bands and marks, the pick, the cursor and the play line.
  useEffect(() => {
    const c = canvas.current;
    if (!c) return;
    const dpr = window.devicePixelRatio || 1;
    c.width = Math.round(width * dpr);
    c.height = Math.round(H * dpr);
    const g = c.getContext('2d');
    if (!g) return;
    g.setTransform(dpr, 0, 0, dpr, 0, 0);
    g.clearRect(0, 0, width, H);
    g.fillStyle = '#121317';
    g.fillRect(0, 0, width, H);
    // Each line's part of the voice, lightly coloured.
    v.marks.forEach((m, k) => {
      const a = tx(m.start);
      const b = tx(v.marks[k + 1]?.start ?? dur);
      if (b < 0 || a > width) return;
      g.fillStyle = steps[k] >= 0 ? COLOURS[k % COLOURS.length] + '22' : '#ffffff0a';
      g.fillRect(a, TAB, b - a, H - TAB);
    });
    if (sel) {
      g.fillStyle = 'rgba(124,92,255,0.35)';
      g.fillRect(tx(Math.min(...sel)), TAB, tx(Math.max(...sel)) - tx(Math.min(...sel)), H - TAB);
    }
    const mid = TAB + (H - TAB) / 2;
    const amp = (H - TAB) / 2 - 4;
    const peaks = wavePeaks(v, t0, t0 + span, Math.max(1, Math.floor(width)));
    let top = 0.05;
    for (let i = 0; i < peaks.length; i++) top = Math.max(top, Math.abs(peaks[i]));
    const k = Math.min(1 / top, 8);
    g.fillStyle = '#c9cbd6';
    for (let x = 0; x < peaks.length / 2; x++) {
      const lo = peaks[x * 2] * k;
      const hi = peaks[x * 2 + 1] * k;
      g.fillRect(x, mid - hi * amp, 1, Math.max(1, (hi - lo) * amp));
    }
    // Marks: a line and a tab with the step number on top.
    g.font = '600 11px system-ui, sans-serif';
    g.textBaseline = 'middle';
    v.marks.forEach((m, i) => {
      const x = tx(m.start);
      if (x < -200 || x > width + 2) return;
      const col = steps[i] >= 0 ? COLOURS[i % COLOURS.length] : '#888';
      g.fillStyle = col;
      g.fillRect(x - 1, TAB, 2, H - TAB);
      const next = v.marks[i + 1] ? tx(v.marks[i + 1].start) : width;
      const label = `${steps[i] >= 0 ? steps[i] + 1 : '–'} ${m.text}`;
      const room = Math.max(22, Math.min(next - x - 2, 220));
      g.save();
      g.beginPath();
      g.rect(x - 1, 0, room, TAB);
      g.clip();
      g.fillRect(x - 1, 0, room, TAB);
      g.fillStyle = '#111';
      g.fillText(label, x + 3, TAB / 2 + 1);
      g.restore();
    });
    // Paste spot and play line.
    g.fillStyle = '#fff';
    const cx = tx(cursor);
    if (cx >= 0 && cx <= width) g.fillRect(cx - 0.5, TAB, 1, H - TAB);
    if (playAt !== null) {
      g.fillStyle = '#3ccf91';
      g.fillRect(tx(playAt) - 1, TAB, 2, H - TAB);
    }
  }, [v, steps, width, t0, span, sel, cursor, playAt, dur]);

  const stop = () => {
    stopRef.current?.();
    stopRef.current = null;
    setPlayAt(null);
  };
  const playPart = () => {
    if (playAt !== null) return stop();
    const c = audioContext();
    if (!c) return;
    const from = sel ? Math.min(...sel) : cursor >= dur - 0.05 ? 0 : cursor;
    const to = sel ? Math.max(...sel) : dur;
    const clip = copyPart(v, from, to);
    if (!clip.length) return;
    const buf = c.createBuffer(1, clip.length, v.rate);
    buf.copyToChannel(clip, 0);
    const s = c.createBufferSource();
    s.buffer = buf;
    s.connect(c.destination);
    const at = c.currentTime + 0.03;
    s.start(at);
    let raf = 0;
    const tick = () => {
      const t = from + Math.max(0, c.currentTime - at);
      if (t >= to) return stop();
      setPlayAt(t);
      raf = requestAnimationFrame(tick);
    };
    raf = requestAnimationFrame(tick);
    stopRef.current = () => {
      cancelAnimationFrame(raf);
      try {
        s.stop();
      } catch {
        /* already stopped */
      }
      s.disconnect();
    };
    setPlayAt(from);
  };

  const local = (e: React.PointerEvent) => e.clientX - (canvas.current?.getBoundingClientRect().left ?? 0);
  const down = (e: React.PointerEvent) => {
    const x = local(e);
    const y = e.clientY - (canvas.current?.getBoundingClientRect().top ?? 0);
    // Marks are moved by their number tab on top (the wave below is for picking a part).
    const reach = e.pointerType === 'touch' ? 12 : 6;
    let k = -1;
    if (y < TAB + reach) {
      let best = Infinity;
      v.marks.forEach((m, i) => {
        const dx = x - tx(m.start);
        // The tab sits just right of its mark; a finger may land a bit left of it.
        if (dx < -reach || dx > 44) return;
        const d = dx < 0 ? -dx : dx / 4;
        if (d < best) {
          best = d;
          k = i;
        }
      });
    }
    (e.target as Element).setPointerCapture(e.pointerId);
    drag.current = { kind: k >= 0 ? 'mark' : 'sel', k, x0: x, t0: xt(x), moved: false, start: v };
  };
  const move = (e: React.PointerEvent) => {
    const d = drag.current;
    if (!d) return;
    const x = local(e);
    if (!d.moved && Math.abs(x - d.x0) < 5) return;
    d.moved = true;
    if (d.kind === 'mark') onEdit(moveMark(d.start, d.k, d.start.marks[d.k].start + xt(x) - d.t0), 'Move line start', true);
    else setSel([d.t0, xt(x)]);
  };
  const up = (e: React.PointerEvent) => {
    const d = drag.current;
    drag.current = null;
    if (!d) return;
    if (d.kind === 'mark' && d.moved) {
      onEdit(moveMark(d.start, d.k, d.start.marks[d.k].start + xt(local(e)) - d.t0), 'Move line start');
      return;
    }
    if (!d.moved) {
      // A tap: the paste spot (and play from here).
      setSel(null);
      setCursor(xt(d.x0));
    }
  };

  const selLen = sel ? Math.abs(sel[1] - sel[0]) : 0;
  const hasSel = selLen > 0.01;
  const cut = () => {
    if (!sel) return;
    stop();
    onEdit(cutPart(v, sel[0], sel[1]), 'Cut part');
    setCursor(Math.min(...sel));
    setSel(null);
  };
  const copy = () => {
    if (!sel) return;
    copied = copyPart(v, sel[0], sel[1]);
    setHasClip(true);
  };
  const paste = () => {
    if (!copied) return;
    stop();
    onEdit(pastePart(v, cursor, copied), 'Paste part');
    setSel([cursor, cursor + copied.length / v.rate]);
  };
  const trim = () => {
    stop();
    onEdit(trimEnds(v), 'Trim quiet ends');
    setSel(null);
    setCursor(0);
  };
  const zoomTo = (z: number) => {
    // Keep the paste spot (or the pick) in view.
    const focus = sel ? Math.min(...sel) : cursor;
    const sp = dur / z;
    setZoom(z);
    setPos(z === 1 ? 0 : Math.max(0, Math.min(1, (focus - sp / 2) / (dur - sp))));
  };
  const zi = ZOOMS.indexOf(zoom);

  return (
    <div className="voice-editor" data-testid="voice-editor" data-length={dur.toFixed(3)} data-marks={v.marks.map((m) => m.start.toFixed(3)).join(',')} data-steps={steps.join(',')}>
      <div ref={wrap} className="voice-wave-wrap">
        <canvas
          ref={canvas}
          className="voice-wave"
          style={{ width: '100%', height: H }}
          onPointerDown={down}
          onPointerMove={move}
          onPointerUp={up}
          onPointerCancel={() => (drag.current = null)}
          data-testid="voice-wave"
        />
      </div>
      <div className="row voice-zoom">
        <button type="button" className="icon-btn" disabled={zi <= 0} onClick={() => zoomTo(ZOOMS[zi - 1])} aria-label="Zoom out" title="Zoom out">
          <Icon name="zoomOut" size={13} />
        </button>
        {zoom > 1 ? (
          <input type="range" min={0} max={1} step={0.001} value={pos} onChange={(e) => setPos(Number(e.target.value))} aria-label="Move along the voice" data-testid="voice-scroll" />
        ) : (
          <span className="muted small grow">Zoom in to see small bits</span>
        )}
        <button type="button" className="icon-btn" disabled={zi >= ZOOMS.length - 1} onClick={() => zoomTo(ZOOMS[zi + 1])} aria-label="Zoom in" title="Zoom in" data-testid="voice-zoom-in">
          <Icon name="zoomIn" size={13} />
        </button>
      </div>
      <div className="small muted voice-time" data-testid="voice-time">
        {hasSel ? `Picked ${clock(Math.min(...sel!))} to ${clock(Math.max(...sel!))} (${selLen.toFixed(1)} s)` : `Here: ${clock(cursor)}`} · Length {clock(dur)}
      </div>
      <div className="row wrap">
        <button type="button" className="btn small" onClick={playPart} data-testid="voice-play">
          <Icon name={playAt !== null ? 'stop' : 'play'} size={11} /> {playAt !== null ? 'Stop' : hasSel ? 'Play part' : 'Play'}
        </button>
        <button type="button" className="btn small" disabled={!hasSel} onClick={cut} data-testid="voice-cut">
          Cut
        </button>
        <button type="button" className="btn small" disabled={!hasSel} onClick={copy} data-testid="voice-copy">
          <Icon name="copy" size={11} /> Copy
        </button>
        <button type="button" className="btn small" disabled={!hasClip} onClick={paste} data-testid="voice-paste">
          Paste
        </button>
        <button type="button" className="btn small" onClick={trim} data-testid="voice-trim">
          Trim quiet ends
        </button>
        <button type="button" className="btn small" disabled={!canUndo} onClick={onUndo} data-testid="voice-undo">
          <Icon name="undo" size={11} /> Undo
        </button>
      </div>
      <p className="muted small">
        Drag on the wave to pick a part (then Cut or Copy). Tap to choose where Paste goes. Drag a coloured number tab on top to move where that line starts; the number is the step it goes on.
      </p>
    </div>
  );
}
