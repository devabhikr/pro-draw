import { useCallback, useEffect, useRef, useState } from 'react';
import { drawFilm } from '@/engine/letters/draw';
import { PAGE_W } from '@/engine/letters/art';
import { finishedAt, pageAt, type Film } from '@/engine/letters/film';
import { audioContext } from '@/services/audio/audioPlayer';
import { loadLetterFonts } from '@/services/letters/lettersFonts';
import { loadLetterSounds, scheduleLetters } from '@/services/letters/lettersSound';

const LEAD = 0.05;

/** Plays the film on a canvas, with its sound as the clock. */
export function usePlayer(film: Film) {
  const canvas = useRef<HTMLCanvasElement>(null);
  const [time, setTime] = useState(0);
  const [playing, setPlaying] = useState(false);
  const now = useRef(0);
  const stopper = useRef<(() => void) | null>(null);
  const shown = useRef(film);

  const draw = useCallback((f: Film) => {
    const c = canvas.current?.getContext('2d', { alpha: false });
    if (!c) return;
    // The first moment is an empty page: until it plays, the first finished picture is shown instead.
    const first = now.current === 0 && !stopper.current ? f.pages.find((p) => p.kind === 'picture') : undefined;
    drawFilm(c, f, first?.kind === 'picture' ? finishedAt(f, first.item.key)!.done : now.current, c.canvas.width / PAGE_W);
  }, []);

  const pause = useCallback(() => {
    stopper.current?.();
    stopper.current = null;
    setPlaying(false);
  }, []);

  const seek = useCallback(
    (t: number) => {
      pause();
      now.current = Math.min(Math.max(0, t), shown.current.total);
      setTime(now.current);
      draw(shown.current);
    },
    [draw, pause],
  );

  /** Plays from a moment (default: from here, or from the start when it is at the end). */
  const play = useCallback(
    async (from?: number, until?: number) => {
      pause();
      const f = shown.current;
      const start = from ?? (now.current >= f.total - 0.05 ? 0 : now.current);
      const end = Math.min(until ?? f.total, f.total);
      let live = true;
      let frame = 0;
      let quiet = () => {};
      stopper.current = () => {
        live = false;
        cancelAnimationFrame(frame);
        quiet();
      };
      setPlaying(true);
      // Asked for right at the tap, or the phone keeps the sound off.
      const ctx = audioContext();
      const { buffers } = await loadLetterSounds(f);
      if (!live) return;
      let clock = () => (performance.now() - t0) / 1000;
      const t0 = performance.now();
      if (ctx) {
        const out = ctx.createGain();
        out.connect(ctx.destination);
        const at = ctx.currentTime + LEAD;
        const running = scheduleLetters(ctx, f, buffers, { from: start, at, destination: out });
        clock = () => ctx.currentTime - at;
        quiet = () => {
          for (const s of running) s.stop();
          out.disconnect();
        };
      }
      const step = () => {
        if (!live) return;
        now.current = Math.min(end, start + Math.max(0, clock()));
        setTime(now.current);
        draw(f);
        if (now.current >= end) pause();
        else frame = requestAnimationFrame(step);
      };
      step();
    },
    [draw, pause],
  );

  // After a change the same picture stays in view, finished, so the change can be seen.
  useEffect(() => {
    const before = shown.current;
    shown.current = film;
    if (before !== film) {
      pause();
      const page = before.pages[pageAt(before, now.current)];
      const same = page?.kind === 'picture' ? finishedAt(film, page.item.key) : null;
      const twin = page && page.kind !== 'picture' ? film.pages.find((p) => p.kind === page.kind) : null;
      if (same) now.current = same.done;
      else if (twin) now.current = Math.min(twin.to - 0.1, twin.from + now.current - page.from);
      now.current = Math.min(now.current, film.total);
      setTime(now.current);
    }
    draw(film);
  }, [film, draw, pause]);

  useEffect(() => {
    void loadLetterFonts().then(() => draw(shown.current));
    return pause;
  }, [draw, pause]);

  return { canvas, time, playing, play, pause, seek };
}
