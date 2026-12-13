/** Plays the project's music, voice and sound effects in time with the animation. */
import { documentStore } from '@/stores/documentStore';
import { animationStore } from '@/stores/animationStore';
import { audibleClips, scheduleMix } from '@/engine/audio/audioMix';
import { loadClipBuffers } from './audioSources';
import { toast } from '@/stores/uiStore';

let ctx: AudioContext | null = null;
let out: GainNode | null = null;
let sources: AudioBufferSourceNode[] = [];
let token = 0;
let muted = false;

// Whatever stops playback (pause, stop, the end of the video, a new picture) also stops the sound.
animationStore.subscribe((s, prev) => {
  if (prev.playing && !s.playing) stopAudio();
});

/** Silences playback (while recording a voice, so the speaker does not leak into the mic). */
export function setPlaybackMuted(m: boolean) {
  muted = m;
  if (m) stopAudio();
}

export function audioContext(): AudioContext | null {
  if (typeof AudioContext === 'undefined') return null;
  ctx ??= new AudioContext({ latencyHint: 'interactive' });
  if (ctx.state === 'suspended') void ctx.resume();
  return ctx;
}

/**
 * Starts sound at timeline time `from`. `elapsed` says how far the picture has moved since then
 * (by default: since this call). Resolves when the sound is scheduled (or there is none).
 */
export function startAudio(from: number, elapsed?: () => number): Promise<void> {
  stopAudio();
  if (muted || animationStore.getState().speed !== 1) return Promise.resolve();
  const doc = documentStore.getState().doc;
  const videoEnd = doc.timeline.duration;
  const clips = audibleClips(doc, videoEnd);
  if (!clips.length) return Promise.resolve();
  const c = audioContext();
  if (!c) return Promise.resolve();
  const my = ++token;
  const t0 = performance.now();
  const moved = elapsed ?? (() => (performance.now() - t0) / 1000);
  return loadClipBuffers(clips).then(({ buffers, failed }) => {
    if (my !== token) return;
    if (failed.length) toast(`Could not play: ${failed.map((f) => f.name).join(', ')}`, 'warning');
    const lead = 0.03;
    const now = from + moved() + lead;
    out = c.createGain();
    out.connect(c.destination);
    sources = scheduleMix(c, doc, buffers, { from: now, at: c.currentTime + lead, videoEnd, destination: out });
  });
}

export function stopAudio() {
  token++;
  for (const s of sources) {
    try {
      s.stop();
    } catch {
      /* not started */
    }
  }
  sources = [];
  out?.disconnect();
  out = null;
}

/** Plays one sound on its own (the ▶ button in the Audio panel). Returns a stop function. */
export async function previewSound(buffer: AudioBuffer, offset = 0, volume = 1, seconds?: number): Promise<() => void> {
  const c = audioContext();
  if (!c) return () => {};
  const g = c.createGain();
  g.gain.value = volume;
  g.connect(c.destination);
  const s = c.createBufferSource();
  s.buffer = buffer;
  s.connect(g);
  s.start(c.currentTime + 0.02, offset, seconds);
  return () => {
    try {
      s.stop();
    } catch {
      /* already stopped */
    }
    g.disconnect();
  };
}
