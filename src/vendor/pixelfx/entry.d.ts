/** Types for the small part of pixelfx that ProDraw uses (see entry.js). */
export interface FxMeta {
  name: string;
  size: [number, number];
  origin: [number, number];
  duration: number;
  loop: boolean;
  fps: number;
  options?: Record<string, unknown>;
}
export interface FxModule {
  meta: FxMeta;
}
export interface Frame {
  w: number;
  h: number;
  ox: number;
  oy: number;
  /** Opaque and see-through colour, 0xAABBGGRR. */
  color: Uint32Array;
  /** Glow that is added on top, 0x00BBGGRR. */
  light: Uint32Array;
}
export interface Fx {
  update(dt: number): void;
  draw(frame: Frame, layer?: 'back' | 'front'): void;
}
export function createFx(mod: FxModule, options?: Record<string, unknown>): Fx;
export function createFrame(w: number, h: number, ox?: number, oy?: number): Frame;
export function clearFrame(f: Frame): Frame;
export const effects: { burst: FxModule; confetti: FxModule; firework: FxModule };
