import { existsSync, readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { SOUND_FILES } from './soundFiles';

describe('ready-made sound files', () => {
  it('every file is in the app and kept for offline use', () => {
    const sw = readFileSync('public/sw.js', 'utf8');
    for (const s of SOUND_FILES) {
      expect(existsSync(`public/${s.src}`), s.src).toBe(true);
      expect(sw.includes(`'./${s.src}'`), s.src).toBe(true);
      expect(s.length).toBeGreaterThan(0.3);
    }
  });

  it('has music, fun sounds and voice clips in both languages', () => {
    expect(SOUND_FILES.filter((s) => s.kind === 'music').length).toBeGreaterThanOrEqual(5);
    expect(SOUND_FILES.filter((s) => s.kind === 'effect').length).toBeGreaterThanOrEqual(10);
    const en = SOUND_FILES.filter((s) => s.lang === 'en').map((s) => s.src.split('/').pop());
    const hi = SOUND_FILES.filter((s) => s.lang === 'hi').map((s) => s.src.split('/').pop());
    expect(hi).toEqual(en);
  });
});
