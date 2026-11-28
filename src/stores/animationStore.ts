/** Playback state for the timeline. The rAF clock lives in engine/animation/playback.ts. */
import { createStore } from 'zustand/vanilla';

export interface AnimationState {
  playing: boolean;
  time: number; // seconds
  speed: number;
  loop: boolean;
  setTime(t: number): void;
  setPlaying(p: boolean): void;
  setSpeed(s: number): void;
  setLoop(l: boolean): void;
}

export const animationStore = createStore<AnimationState>((set) => ({
  playing: false,
  time: 0,
  speed: 1,
  loop: true,
  setTime: (time) => set({ time: Math.max(0, time) }),
  setPlaying: (playing) => set({ playing }),
  setSpeed: (speed) => set({ speed }),
  setLoop: (loop) => set({ loop }),
}));
