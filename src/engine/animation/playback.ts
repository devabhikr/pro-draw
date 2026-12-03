/**
 * requestAnimationFrame playback clock. Advances animationStore.time in real
 * time (× speed), quantized to the project FPS, looping or stopping at the end.
 * Phase 8 will evaluate keyframe tracks against this clock.
 */
import { animationStore } from '@/stores/animationStore';
import { documentStore } from '@/stores/documentStore';
import { startAudio, stopAudio } from '@/services/audio/audioPlayer';

let raf = 0;
let last = 0;
let exact = 0;

function tick(now: number) {
  const a = animationStore.getState();
  if (!a.playing) return;
  const { duration, fps } = documentStore.getState().doc.timeline;
  const dt = (now - last) / 1000;
  last = now;
  exact += dt * a.speed;
  if (exact >= duration) {
    if (a.loop) {
      exact %= duration;
      startAudio(exact);
    } else {
      stopAudio();
      animationStore.setState({ time: duration, playing: false });
      return;
    }
  }
  const quantized = Math.floor(exact * fps) / fps;
  if (quantized !== a.time) a.setTime(quantized);
  raf = requestAnimationFrame(tick);
}

export function play() {
  const a = animationStore.getState();
  if (a.playing) return;
  const { duration } = documentStore.getState().doc.timeline;
  exact = a.time >= duration ? 0 : a.time;
  a.setPlaying(true);
  startAudio(exact);
  last = performance.now();
  raf = requestAnimationFrame(tick);
}

export function pause() {
  cancelAnimationFrame(raf);
  stopAudio();
  animationStore.getState().setPlaying(false);
}

/** Play from where it stopped, or pause and keep the same spot (Space key). */
export function togglePlay() {
  if (animationStore.getState().playing) pause();
  else play();
}

export function stop() {
  pause();
  animationStore.getState().setTime(0);
}

export function seek(t: number) {
  const { duration, fps } = documentStore.getState().doc.timeline;
  const clamped = Math.max(0, Math.min(duration, t));
  exact = clamped;
  animationStore.getState().setTime(Math.round(clamped * fps) / fps);
}

export function stepFrame(dir: 1 | -1) {
  const { fps } = documentStore.getState().doc.timeline;
  pause();
  seek(animationStore.getState().time + dir / fps);
}
