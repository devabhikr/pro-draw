import { describe, expect, it } from 'vitest';
import { DOTS_GAP, SENTENCE_GAP, VOICES, defaultVoice, joinSentences, kokoroTokens, sentences, trimQuiet, voiceChoices, voiceInfo } from './piper';

describe('natural voice helpers', () => {
  it('reads the same sound numbers as Kokoro', () => {
    expect(kokoroTokens('həlˈoʊ fɹˈɛndz! nəmˈʌsteː dˈoːstõ')).toEqual([50, 83, 54, 156, 57, 135, 16, 48, 123, 156, 86, 56, 46, 68, 5, 16, 56, 83, 55, 156, 138, 61, 62, 47, 158, 16, 46, 156, 57, 158, 61, 62]);
  });

  it('splits sentences with a pause, longer after "..."', () => {
    expect(sentences('Hello friends!  Slowly, slowly... Now red.')).toEqual([
      { text: 'Hello friends!', gap: SENTENCE_GAP },
      { text: 'Slowly, slowly...', gap: DOTS_GAP },
      { text: 'Now red.', gap: SENTENCE_GAP },
    ]);
    expect(sentences('नमस्ते दोस्तों! चलो रंग भरें।').map((s) => s.text)).toEqual(['नमस्ते दोस्तों!', 'चलो रंग भरें.']);
    expect(sentences('Which colour next? Red!').length).toBe(2);
    expect(sentences('   ')).toEqual([]);
  });

  it('cuts quiet edges and joins with gaps', () => {
    const pcm = new Float32Array(1000);
    pcm.fill(0.5, 400, 600);
    const t = trimQuiet(pcm, 1000);
    expect(t.length).toBe(200 + 80);
    const j = joinSentences([{ pcm: t, gap: 0.3 }, { pcm: t, gap: 0.3 }], 1000);
    expect(j.length).toBe(50 + 280 + 300 + 280 + 120);
    expect(j[0]).toBe(0);
  });

  it('uses natural Kokoro voices by default', () => {
    expect(defaultVoice('en')).toBe('kokoro-af_heart');
    expect(defaultVoice('hi')).toBe('st-hi-F4');
  });

  it('a removed voice is offered only to a project that still uses it', () => {
    const ids = (now: string) => voiceChoices('hi', now).map((x) => x.value);
    expect(ids('st-hi-F4')).not.toContain('kokoro-hf_alpha');
    expect(new Set(ids('st-hi-F4')).size).toBe(ids('st-hi-F4').length);
    expect(ids('kokoro-hf_alpha')[0]).toBe('kokoro-hf_alpha');
    expect(voiceInfo('kokoro-hf_alpha')?.engine).toBe('kokoro');
    expect(VOICES.filter((v) => v.engine === 'kokoro').length).toBeGreaterThanOrEqual(6);
  });
});

describe('Supertonic voice tags', () => {
  it('turns [laughs] and (sighs) into the voice tags and drops others', async () => {
    const { supertonicText, dropTags, prepText } = await import('./supertonic');
    expect(supertonicText('Wow [laughs] so pretty (sighs) [whispers] now red.')).toBe('Wow <laugh> so pretty <sigh> now red.');
    expect(supertonicText('Take a <breath> and go!')).toBe('Take a <breath> and go!');
    expect(dropTags('Wow [laughs] so pretty <sigh> now red.')).toBe('Wow so pretty now red.');
    expect(prepText('Hello friends', 'en')).toBe('<en>Hello friends.</en>');
  });

  it('has new voices in English and Hindi', () => {
    expect(VOICES.filter((v) => v.engine === 'supertonic' && v.lang === 'en').length).toBe(10);
    expect(VOICES.filter((v) => v.engine === 'supertonic' && v.lang === 'hi').length).toBe(10);
  });
});
