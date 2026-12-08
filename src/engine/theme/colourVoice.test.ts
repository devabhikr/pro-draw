import { describe, expect, it } from 'vitest';
import { existsSync } from 'node:fs';
import { ALL_COLOUR_CLIPS, colourVoice, sayNamesOn } from './colourVoice';
import { colourKey, colourName } from '../story/templates';

describe('colour names said out loud', () => {
  it('finds the colour key and its clip in both languages', () => {
    expect(colourKey('#e02020')).toBe('red');
    expect(colourKey('#8cc8f0')).toBe('skyblue');
    expect(colourKey('#fafafa')).toBe('white');
    expect(colourKey('nope')).toBeNull();
    expect(colourName('#e02020', 'hi')).toBe('लाल');
    expect(colourVoice('#e02020', 'en')).toEqual({ src: 'colour-names/en/red.mp3', length: expect.any(Number) });
    expect(colourVoice('#2050d0', 'hi')?.src).toBe('colour-names/hi/blue.mp3');
  });

  it('has a clip file for every colour', () => {
    expect(ALL_COLOUR_CLIPS).toHaveLength(30);
    for (const f of ALL_COLOUR_CLIPS) expect(existsSync(`public/${f}`), f).toBe(true);
  });

  it('is on with learn colours unless switched off', () => {
    expect(sayNamesOn({ theme: undefined })).toBe(false);
    expect(sayNamesOn({ theme: { learn: true } as never })).toBe(true);
    expect(sayNamesOn({ theme: { learn: true, sayNames: false } as never })).toBe(false);
  });
});
