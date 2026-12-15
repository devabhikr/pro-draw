import { describe, expect, it } from 'vitest';
import { mirrorOrder, mirrorTwins, type MirrorItem } from './mirror';

const box = (id: string, x: number, y: number, w: number, h: number, colour: string): MirrorItem => ({ id, b: { minX: x, minY: y, maxX: x + w, maxY: y + h }, colour });

describe('matching sides', () => {
  // A butterfly: body in the middle, two wings and two spots on each side.
  const items = [
    box('body', 380, 300, 40, 300, '#ffe600'),
    box('wingL', 70, 150, 260, 250, '#ff4fa0'),
    box('spotL', 110, 190, 40, 40, '#ffe600'),
    box('lowL', 120, 420, 220, 260, '#b445e8'),
    box('wingR', 470, 152, 262, 248, '#ff4fa0'),
    box('spotR', 650, 190, 40, 40, '#ffe600'),
    box('lowR', 460, 420, 220, 260, '#b445e8'),
    box('odd', 600, 600, 30, 30, '#00ff00'),
  ];
  it('finds twins on the other side with the same colour and size', () => {
    const t = mirrorTwins(items);
    expect(t.get('wingL')).toBe('wingR');
    expect(t.get('spotR')).toBe('spotL');
    expect(t.get('lowL')).toBe('lowR');
    expect(t.has('body')).toBe(false);
    expect(t.has('odd')).toBe(false);
  });
  it('puts each twin right after its pair', () => {
    const t = mirrorTwins(items);
    expect(mirrorOrder(['body', 'wingL', 'spotL', 'lowL', 'wingR', 'spotR', 'lowR', 'odd'], t)).toEqual(['body', 'wingL', 'wingR', 'spotL', 'spotR', 'lowL', 'lowR', 'odd']);
  });
  it('does not pair parts of a different colour', () => {
    const t = mirrorTwins([box('a', 0, 0, 50, 50, '#ff0000'), box('b', 150, 0, 50, 50, '#0000ff')]);
    expect(t.size).toBe(0);
  });
});
