import { describe, expect, it } from 'vitest';
import { createDocument } from '@/services/projectService';
import { DEFAULT_THEME } from './theme';
import { templateOf, templateTheme, VIDEO_TEMPLATES } from './templates';

const by = (id: string) => VIDEO_TEMPLATES.find((t) => t.id === id)!;

describe('video templates', () => {
  it('each one is recognised after it is applied, also on top of any other', () => {
    for (const a of VIDEO_TEMPLATES)
      for (const b of VIDEO_TEMPLATES) {
        const theme = templateTheme(templateTheme(DEFAULT_THEME, a), b);
        expect(templateOf({ theme, style: b.style })).toBe(b.id);
      }
  });

  it('turns off the game and effects of the one before', () => {
    const t = templateTheme(templateTheme(DEFAULT_THEME, by('guess-colour')), by('night-glow'));
    expect(t.neon).toBe(true);
    expect(t.guess).toBeUndefined();
    expect(t.finishFx).toBeUndefined();
    expect(t.frame).toBe('none');
  });

  it('keeps the logo, own hand and picture name', () => {
    const mine = { ...DEFAULT_THEME, logo: { src: 'data:x', corner: 'tl' as const }, pictureName: 'Cat', nameLang: 'hi' as const };
    const t = templateTheme(mine, by('art-class'));
    expect(t).toMatchObject({ logo: mine.logo, pictureName: 'Cat', nameLang: 'hi', board: 'easel' });
  });

  it('a plain video, or one changed after, is no template', () => {
    expect(templateOf(createDocument())).toBeNull();
    const t = by('counting');
    expect(templateOf({ theme: { ...templateTheme(DEFAULT_THEME, t), board: 'easel' }, style: t.style })).toBeNull();
  });
});
