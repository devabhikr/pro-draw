/** Pictures made of a circle, a triangle and a square. */
import { circ, rect, tri } from '../path';
import type { LetterPicture } from '../types';

/** The three shapes on top of the page. */
export const SHAPE_ROW = [
  { d: circ(250, 560, 105), colour: '#ff5a6e', x: 250 },
  { d: tri(540, 452, 240, 212), colour: '#2fae5a', x: 540 },
  { d: rect(725, 455, 210, 210), colour: '#3b6cff', x: 830 },
];

export const SHAPES: LetterPicture[] = [
  {
    id: 'house',
    kind: 'shapes',
    letter: '',
    word: 'घर',
    lines: { write: 'इन तीनों से क्या बनेगा?', talk: 'अरे वाह! मैं तो घर बन गया!' },
    voice: 'M1',
    pitch: 1.12,
    parts: [
      { d: rect(675, 820, 85, 170), fill: '#c96b4a', from: 2, n: 4 },
      { d: rect(300, 1060, 480, 420), fill: '#ffd98a', from: 2, n: 0 },
      { d: tri(540, 795, 640, 285), fill: '#ff6b5e', from: 1, n: 1 },
      { d: circ(540, 975, 44), fill: '#8fd6ff', from: 0, n: 5 },
      { d: rect(475, 1325, 130, 155), fill: '#8a5a36', from: 2, n: 2 },
      { d: circ(425, 1170, 58), fill: '#ffffff', from: 0, n: 3 },
      { d: circ(655, 1170, 58), fill: '#ffffff', from: 0, n: 3 },
      { d: circ(880, 885, 74), fill: '#ffc933', from: 0, n: 6, still: true },
    ],
    eyes: [[425, 1170, 0.8], [655, 1170, 0.8]],
    mouth: [540, 1238, 46],
    blush: [[345, 1250], [735, 1250]],
    base: 1480,
    dy: 125,
    extra: 'house',
  },
  {
    id: 'cat',
    kind: 'shapes',
    letter: '',
    word: 'बिल्ली',
    lines: { write: 'अब इन्हीं से कुछ और बनाते हैं!', talk: 'म्याऊँ! मैं हूँ बिल्ली!' },
    voice: 'F1',
    pitch: 1.25,
    parts: [
      { d: 'M 690 1375 C 900 1395 935 1200 868 1110 C 835 1075 785 1110 808 1152 C 850 1235 820 1312 680 1310 Z', fill: '#ff9d3b', n: 20, swing: [700, 1340, 0.16] },
      { d: rect(260, 1405, 560, 85), fill: '#6d8bff', from: 2, n: 0 },
      { d: tri(540, 930, 470, 490), fill: '#ff9d3b', from: 1, n: 1 },
      { d: tri(405, 765, 170, 175), fill: '#ff8420', from: 1, n: 3 },
      { d: tri(675, 765, 170, 175), fill: '#ff8420', from: 1, n: 3 },
      { d: circ(540, 1000, 190), fill: '#ff9d3b', from: 0, n: 2 },
      { d: circ(468, 1398, 46), fill: '#fff3e2', from: 0, n: 4 },
      { d: circ(612, 1398, 46), fill: '#fff3e2', from: 0, n: 4 },
      { d: circ(462, 975, 54), fill: '#ffffff', from: 0, n: 5 },
      { d: circ(618, 975, 54), fill: '#ffffff', from: 0, n: 5 },
      { d: 'M 540 1078 L 512 1044 L 568 1044 Z', fill: '#ff7d93', from: 1, n: 6, lw: 9 },
      { d: 'M 505 835 L 512 880', n: 21, lw: 10 },
      { d: 'M 540 828 L 540 884', n: 22, lw: 10 },
      { d: 'M 575 835 L 568 880', n: 23, lw: 10 },
      { d: 'M 390 1050 L 280 1030', n: 24, lw: 10 },
      { d: 'M 392 1085 L 285 1100', n: 25, lw: 10 },
      { d: 'M 690 1050 L 800 1030', n: 26, lw: 10 },
      { d: 'M 688 1085 L 795 1100', n: 27, lw: 10 },
    ],
    eyes: [[462, 975, 0.75], [618, 975, 0.75]],
    mouth: [540, 1106, 38],
    blush: [[410, 1075], [670, 1075]],
    base: 1490,
    dy: 125,
  },
];
