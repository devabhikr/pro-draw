/** Inline stroke icon set (24×24, currentColor). No icon-font dependency. */
import type { CSSProperties } from 'react';

const P: Record<string, string> = {
  select: 'M5 3l13 8-6 1.5L9 19z',
  move: 'M12 3v18M3 12h18M12 3l-3 3M12 3l3 3M12 21l-3-3M12 21l3-3M3 12l3-3M3 12l3 3M21 12l-3-3M21 12l-3 3',
  pen: 'M12 19l7-7-4-8-11 4 8 4zM4 8l8 4M12 12a1.5 1.5 0 1 0 0.01 0M12 19l2 2',
  node: 'M4 18C8 6 16 6 20 18M3 16h3v3H3zM18 16h3v3h-3zM10 6h4M12 6V9',
  pencil: 'M4 20l4-1 11-11-3-3L5 16zM14 6l3 3',
  brush: 'M9 15c-3 0-4 2-4 5 3 0 5-1 5-4zM10 14l9-10 1 1-9 10z',
  eraser: 'M4 15l8-8 7 7-5 5H8zM9 19h11M8 11l6 6',
  shape: 'M4 4h8v8H4zM17 13a4 4 0 1 1 0 8 4 4 0 0 1 0-8z',
  fill: 'M5 11l7-7 7 7-7 7zM19 15s2 2.5 2 4a2 2 0 0 1-4 0c0-1.5 2-4 2-4M5 11h14',
  gradient: 'M4 4h16v16H4zM4 20L20 4M9 20l11-11M4 15L15 4',
  eyedropper: 'M15 4l5 5-2 2-5-5zM13 6l-8 8v3h3l8-8',
  text: 'M5 6V4h14v2M12 4v16M9 20h6',
  hand: 'M8 13V6a1.5 1.5 0 0 1 3 0v5M11 11V4.5a1.5 1.5 0 0 1 3 0V11M14 11V6a1.5 1.5 0 0 1 3 0v7c0 4-2.5 7-6 7-2.5 0-4-1.2-5.5-3.5L3.8 13a1.4 1.4 0 0 1 2.3-1.6L8 13.5',
  new: 'M6 3h8l4 4v14H6zM14 3v4h4M12 11v6M9 14h6',
  open: 'M3 7h6l2 2h10v10H3zM3 7V5h6',
  save: 'M5 4h11l3 3v13H5zM8 4v5h7V4M8 20v-6h8v6',
  undo: 'M9 14L4 9l5-5M4 9h10a6 6 0 0 1 0 12h-3',
  redo: 'M15 14l5-5-5-5M20 9H10a6 6 0 0 0 0 12h3',
  zoomIn: 'M11 4a7 7 0 1 1 0 14 7 7 0 0 1 0-14zM16 16l5 5M8 11h6M11 8v6',
  zoomOut: 'M11 4a7 7 0 1 1 0 14 7 7 0 0 1 0-14zM16 16l5 5M8 11h6',
  fit: 'M4 9V4h5M15 4h5v5M20 15v5h-5M9 20H4v-5',
  canvas: 'M4 6h16v12H4zM4 3v2M20 3v2M2 6h1M2 18h1',
  export: 'M12 3v12M7 8l5-5 5 5M5 15v5h14v-5',
  settings: 'M12 9a3 3 0 1 1 0 6 3 3 0 0 1 0-6zM12 2v3M12 19v3M2 12h3M19 12h3M4.9 4.9l2.1 2.1M17 17l2.1 2.1M4.9 19.1L7 17M17 7l2.1-2.1',
  eye: 'M2 12s4-7 10-7 10 7 10 7-4 7-10 7S2 12 2 12zM12 9a3 3 0 1 1 0 6 3 3 0 0 1 0-6z',
  eyeOff: 'M3 3l18 18M10.6 5.1A10 10 0 0 1 12 5c6 0 10 7 10 7a17 17 0 0 1-3 3.6M6.6 6.6A17 17 0 0 0 2 12s4 7 10 7a10 10 0 0 0 4.4-1',
  lock: 'M6 11h12v9H6zM8 11V8a4 4 0 0 1 8 0v3',
  unlock: 'M6 11h12v9H6zM8 11V8a4 4 0 0 1 7.7-1.5',
  plus: 'M12 5v14M5 12h14',
  trash: 'M4 7h16M9 7V4h6v3M6 7l1 13h10l1-13M10 11v6M14 11v6',
  copy: 'M8 8h12v12H8zM4 16V4h12',
  up: 'M12 19V5M6 11l6-6 6 6',
  down: 'M12 5v14M6 13l6 6 6-6',
  group: 'M3 3h7v7H3zM14 14h7v7h-7zM14 3h7v7h-7z',
  play: 'M7 4l13 8-13 8z',
  pause: 'M7 4h4v16H7zM14 4h4v16h-4z',
  stop: 'M6 6h12v12H6z',
  prev: 'M18 5L9 12l9 7zM6 5v14',
  next: 'M6 5l9 7-9 7zM18 5v14',
  chevronDown: 'M6 9l6 6 6-6',
  chevronRight: 'M9 6l6 6-6 6',
  close: 'M6 6l12 12M18 6L6 18',
  swap: 'M7 4L3 8l4 4M3 8h13M17 12l4 4-4 4M21 16H8',
  vector: 'M5 19L19 5M5 16a3 3 0 1 1 0 6M19 2a3 3 0 1 1 0 6',
  layers: 'M12 3l9 5-9 5-9-5zM3 13l9 5 9-5',
  steps: 'M3 20h5v-5h5v-5h5V5h3M6 6l3-3M6 3v3h3',
  reveal: 'M4 4h16v16H4zM4 14c4-1 6-6 10-6M9 20c2-5 6-8 11-9',
  speed: 'M5 17a8 8 0 1 1 14 0M12 13l4-4',
  image: 'M4 5h16v14H4zM4 16l5-5 4 4 3-3 4 4M15.5 9a1 1 0 1 0 .01 0',
  trace: 'M5 19c2-8 5-12 9-12s4 4 1 6-7 2-5-2M14 3v3M18 5l-2 2',
  keyframe: 'M12 4l6 8-6 8-6-8z',
  grid: 'M4 4h16v16H4zM4 10h16M4 16h16M10 4v16M16 4v16',
  ruler: 'M3 17L17 3l4 4L7 21zM7 13l2 2M10 10l2 2M13 7l2 2',
  keyboard: 'M3 6h18v12H3zM7 10h.01M11 10h.01M15 10h.01M7 14h10',
  music: 'M9 18V5l11-2v13M9 18a3 3 0 1 1-6 0 3 3 0 0 1 6 0zM20 16a3 3 0 1 1-6 0 3 3 0 0 1 6 0zM9 9l11-2',
  mic: 'M12 3a3 3 0 0 1 3 3v6a3 3 0 0 1-6 0V6a3 3 0 0 1 3-3zM5 11a7 7 0 0 0 14 0M12 18v3M8 21h8',
  logo: 'M5 19c3-9 7-13 15-14-3 4-5 9-6 14M5 19a2 2 0 1 0 .01 0',
  corner: 'M5 19L12 5l7 14',
  smooth: 'M4 17c3-12 13-12 16 0M7 8h10',
  symmetric: 'M4 17c3-12 13-12 16 0M6 8h12M12 6v4',
  closePath: 'M6 6a6 6 0 1 0 12 0M6 6l12 0',
  openPath: 'M6 9a6 6 0 1 0 12 0M15 5l3 4',
  merge: 'M7 4v6l5 5 5-5V4M12 15v5M8 20h8',
  wand: 'M4 20L15 9M14 4v3M18 6l-2 2M20 10h-3M17 4l1 1',
};

export type IconName = keyof typeof P;

export function Icon({ name, size = 18, style, className }: { name: IconName | string; size?: number; style?: CSSProperties; className?: string }) {
  return (
    <svg className={className} width={size} height={size} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth={1.7} strokeLinecap="round" strokeLinejoin="round" style={style} aria-hidden>
      <path d={P[name] ?? P.select} />
    </svg>
  );
}
