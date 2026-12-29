import { describe, expect, it } from 'vitest';
import { findLineStarts, parsePlainLines, parseScript, parseTime, placeScript, scriptHasTimes, stepListText, trimQuiet } from './script';

describe('voice file script', () => {
  it('reads times', () => {
    expect(parseTime('3')).toBe(3);
    expect(parseTime('0:03')).toBe(3);
    expect(parseTime('1:02.5')).toBe(62.5);
    expect(parseTime('00:01:02,500')).toBe(62.5);
    expect(parseTime('abc')).toBeNull();
  });

  it('reads plain lines, step numbers and skips other text', () => {
    const s = parseScript('My sun video\n0:00 First draw a big circle\n[0:04] - Now the rays\n0:09 #5 Colour it yellow\n0:12 Step 2: Eyes\n0:15 3) Smile\n1. Draw (red)\n');
    expect(s).toEqual([
      { start: 0, text: 'First draw a big circle' },
      { start: 4, text: 'Now the rays' },
      { start: 9, step: 5, text: 'Colour it yellow' },
      { start: 12, step: 2, text: 'Eyes' },
      { start: 15, step: 3, text: 'Smile' },
    ]);
  });

  it('reads subtitle files', () => {
    const s = parseScript('1\n00:00:01,000 --> 00:00:03,500\nDraw a circle\n\n2\n00:00:04,000 --> 00:00:06,000\nNow the rays\nso pretty\n');
    expect(s).toEqual([
      { start: 1, end: 3.5, text: 'Draw a circle' },
      { start: 4, end: 6, text: 'Now the rays so pretty' },
    ]);
  });

  it('puts lines on draw steps in order, numbered lines on their step', () => {
    const steps = [{ phase: 'draw' }, { phase: 'draw' }, { phase: 'colour' }, { phase: 'draw' }] as const;
    const { pieces, unused } = placeScript(parseScript('0:00 a\n0:02 3. b\n0:05 c\n0:07 d\n0:09 e'), [...steps], 10);
    expect(pieces.map((p) => [p.step, p.start, p.end, p.text])).toEqual([
      [0, 0, 2, 'a'],
      [2, 2, 5, 'b'],
      [1, 5, 7, 'c'],
      [3, 7, 9, 'd'],
    ]);
    expect(unused).toBe(1);
    // A numbered line keeps its step even when it comes later.
    const later = placeScript(parseScript('0:00 a\n0:02 b\n0:05 #1 c'), [...steps], 10).pieces;
    expect(later.map((p) => [p.step, p.text])).toEqual([
      [1, 'a'],
      [3, 'b'],
      [0, 'c'],
    ]);
  });

  it('drops lines after the end of the voice', () => {
    const { pieces, unused } = placeScript(parseScript('0:00 a\n0:20 b'), [{ phase: 'draw' }, { phase: 'draw' }], 8);
    expect(pieces).toHaveLength(1);
    expect(pieces[0].end).toBe(8);
    expect(unused).toBe(1);
  });

  it('makes a step list to copy', () => {
    expect(stepListText([{ phase: 'draw', colour: '#ff0000', name: 'Sun' }, { phase: 'colour', colour: '#ffd700', name: 'Blue 3' }])).toBe('1. Draw (red) - Sun\n2. Colour yellow');
  });

  it('trims quiet bits', () => {
    const pcm = new Float32Array(1000);
    for (let i = 400; i < 600; i++) pcm[i] = 0.5;
    const [a, b] = trimQuiet(pcm, 100, 0, 1000);
    expect(a).toBe(394);
    expect(b).toBe(606);
  });
});

describe('voice file without times', () => {
  const rate = 8000;
  /** Talking (a tone) for each [start, end] in seconds, quiet in between. */
  const voice = (parts: [number, number][], len: number) => {
    const pcm = new Float32Array(Math.round(len * rate));
    for (const [a, b] of parts) for (let i = Math.round(a * rate); i < Math.round(b * rate); i++) pcm[i] = 0.3 * Math.sin(i * 0.3);
    return pcm;
  };

  it('reads plain lines with step numbers', () => {
    expect(parsePlainLines('Draw a circle\n\n5. Colour the sun\n')).toEqual([{ text: 'Draw a circle' }, { step: 5, text: 'Colour the sun' }]);
    expect(scriptHasTimes('Draw a circle')).toBe(false);
    expect(scriptHasTimes('0:01 Draw a circle')).toBe(true);
  });

  it('finds where each line starts from the pauses', () => {
    // Three lines, the second has a short pause inside it (between two sentences).
    const pcm = voice([[0.5, 2], [2.8, 4], [4.25, 5.5], [6.4, 8]], 9);
    const t = findLineStarts(pcm, rate, [20, 40, 20]);
    expect(t).toHaveLength(3);
    expect(t[0]).toBeCloseTo(0.45, 1);
    expect(t[1]).toBeCloseTo(2.75, 1);
    expect(t[2]).toBeCloseTo(6.35, 1);
  });

  it('is not confused by many short lines with long pauses inside them', () => {
    // 20 lines; every third one is two sentences with a pause almost as long as between lines.
    const spans: [number, number][] = [];
    const starts: number[] = [];
    const lengths: number[] = [];
    let t = 0.5;
    for (let k = 0; k < 20; k++) {
      starts.push(t);
      const two = k % 3 === 0;
      lengths.push(two ? 20 : 10);
      for (let i = 0; i < (two ? 2 : 1); i++) {
        if (i) t += 0.8;
        spans.push([t, t + 0.8]);
        t += 0.8;
      }
      t += 1;
    }
    const got = findLineStarts(voice(spans, t), rate, lengths);
    expect(got).toHaveLength(20);
    got.forEach((x, i) => expect(Math.abs(x - starts[i]), `line ${i + 1}`).toBeLessThan(0.1));
  });

  it('gives fewer starts when there are not enough pauses', () => {
    const pcm = voice([[0.2, 3]], 4);
    expect(findLineStarts(pcm, rate, [10, 10])).toHaveLength(1);
  });
});
