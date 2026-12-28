/** Main-thread side of the voice worker: one line in, one sound out. */
import type { Progress } from './piper';
import type { VoiceReply, VoiceRequest } from './voice.worker';

/** No sign of life for this long: something is stuck (a long line on a slow computer takes about a minute). */
const STUCK_MS = 5 * 60_000;
/** The voice stays in memory this long after the last line, so changing one line is quick. */
const KEEP_MS = 2 * 60_000;

let worker: Worker | null = null;
let count = 0;
let idle: ReturnType<typeof setTimeout> | undefined;

function drop() {
  worker?.terminate();
  worker = null;
}

/** Says one line in the background. One at a time. */
export function sayInBackground(voice: string, text: string, pitch: number, onProgress?: Progress, pace = 1): Promise<Blob> {
  clearTimeout(idle);
  const w = (worker ??= new Worker(new URL('./voice.worker.ts', import.meta.url), { type: 'module' }));
  const n = ++count;
  return new Promise<Blob>((resolve, reject) => {
    let watch: ReturnType<typeof setTimeout>;
    const end = () => {
      clearTimeout(watch);
      w.onmessage = null;
      w.onerror = null;
      idle = setTimeout(drop, KEEP_MS);
    };
    const fail = (msg: string) => {
      end();
      // A new try starts clean.
      drop();
      reject(new Error(msg));
    };
    const alive = () => {
      clearTimeout(watch);
      watch = setTimeout(() => fail('The voice maker got stuck. Close other tabs and try again, or pick another voice.'), STUCK_MS);
    };
    alive();
    w.onmessage = (e: MessageEvent<VoiceReply>) => {
      const m = e.data;
      if (m.n !== n) return;
      if (m.wav) {
        end();
        resolve(m.wav);
      } else if (m.error) fail(m.error);
      else if (m.progress) {
        alive();
        onProgress?.(...m.progress);
      }
    };
    w.onerror = (e) => fail(e.message || 'The voice maker could not start. Reload the page and try again.');
    w.postMessage({ n, voice, text, pitch, pace } satisfies VoiceRequest);
  });
}
