import { describe, expect, it } from 'vitest';
import { newProject, parseSheet, pictureKey, questionPicture, missingPictures, videoOrder, SAMPLE_SHEET, fixProject } from './model';
import { buildTimeline, questionTimes, sceneAt, voiceLevel } from './timeline';
import { optionBoxes, transitionKind } from './render';

describe('question sheet', () => {
  it('reads the sample sheet with no problems', () => {
    const { questions, problems } = parseSheet(SAMPLE_SHEET);
    expect(problems).toEqual([]);
    expect(questions).toHaveLength(9);
    expect(questions[0]).toMatchObject({ round: 'easy', answer: 0, options: ['Lion', 'Tiger', 'Bear', 'Elephant'], picture: 'lion' });
  });

  it('takes the answer as a letter, a number or the option text, and CSV with quotes', () => {
    const { questions, problems } = parseSheet(
      ['hard,"Capital of India, the country?",Delhi,Mumbai,,,a', 'medium\tQ two\tx\ty\tz\t\t3', 'easy\tQ three\tcat\tdog\t\t\tDog'].join('\n'),
    );
    expect(problems).toEqual([]);
    expect(questions.map((q) => q.answer)).toEqual([0, 2, 1]);
    expect(questions[0].question).toBe('Capital of India, the country?');
    expect(questions[1].options).toEqual(['x', 'y', 'z']);
  });

  it('accepts Hindi and number round words', () => {
    const { questions } = parseSheet('आसान\tQ\ta\tb\t\t\tA\n3\tQ\ta\tb\t\t\tB');
    expect(questions.map((q) => q.round)).toEqual(['easy', 'hard']);
  });

  it('reports plain problems with the row number', () => {
    const { questions, problems } = parseSheet('super\tQ\ta\tb\t\t\tA\neasy\t\ta\tb\nmedium\tQ\ta\t\t\t\tA\nhard\tQ\ta\tb\t\t\tE');
    expect(questions).toEqual([]);
    expect(problems.map((p) => p.row)).toEqual([1, 2, 3, 4]);
    expect(problems[3].message).toContain('A, B');
  });

  it('puts easy, then medium, then hard', () => {
    const { questions } = parseSheet('hard\tH\ta\tb\t\t\tA\neasy\tE\ta\tb\t\t\tA\nmedium\tM\ta\tb\t\t\tA');
    expect(videoOrder(questions).map((q) => q.question)).toEqual(['E', 'M', 'H']);
  });
});

describe('pictures', () => {
  it('matches names loosely', () => {
    expect(pictureKey('Mona Lisa.JPG')).toBe('monalisa');
    expect(pictureKey('mona-lisa')).toBe('monalisa');
  });

  it('falls back to the answer name and lists what is missing', () => {
    const { questions } = parseSheet('easy\tQ\tLion\tTiger\t\t\tA\neasy\tQ2\tCat\tDog\t\t\tB\tpuppy');
    const p = { pictures: { lion: 'data:lion' } };
    expect(questionPicture(p, questions[0])).toBe('data:lion');
    expect(missingPictures(p, questions)).toEqual(['puppy']);
  });
});

describe('timeline', () => {
  it('shows things in order: picture, options, timer, reveal', () => {
    const t = questionTimes(4, 2, 5, 1.5, 'Q');
    expect(t.picture).toBeGreaterThan(t.card);
    expect(t.options[0]).toBeGreaterThan(t.picture);
    expect(t.options[3]).toBeGreaterThan(t.options[2]);
    expect(t.think).toBeGreaterThanOrEqual(t.voice + 2);
    expect(t.reveal).toBeCloseTo(t.think + 5);
    expect(t.end).toBeGreaterThan(t.answerVoice + 1.5);
  });

  it('builds intro, 3 round cards, 9 questions and the outro', () => {
    const p = { ...newProject('t'), music: 'music:x' };
    const tl = buildTimeline(p, () => null);
    expect(tl.scenes.map((s) => s.kind)).toEqual([
      'intro', 'round', 'question', 'question', 'question', 'round', 'question', 'question', 'question', 'round', 'question', 'question', 'question', 'outro',
    ]);
    for (let i = 1; i < tl.scenes.length; i++) expect(tl.scenes[i].start).toBeCloseTo(tl.scenes[i - 1].end);
    expect(tl.duration).toBeCloseTo(tl.scenes[tl.scenes.length - 1].end, 1);
    expect(tl.sounds[0]).toMatchObject({ src: 'music:x', loop: true });
    expect(tl.sounds.filter((s) => s.src === 'sfx:tick')).toHaveLength(9 * 5);
    expect(sceneAt(tl, 0)).toBe(0);
    expect(sceneAt(tl, tl.duration + 5)).toBe(tl.scenes.length - 1);
  });

  it('uses a slide between questions and a splash between rounds', () => {
    const tl = buildTimeline(newProject('t'), () => null);
    expect(transitionKind(tl, 0)).toBeNull();
    expect(transitionKind(tl, 1)).toBe('splash');
    expect(transitionKind(tl, 3)).toBe('slide');
    expect(transitionKind(tl, 5)).toBe('splash');
  });

  it('reads voice loudness for the mouth', () => {
    const tl = { sounds: [{ src: 'v', start: 1, volume: 1, voice: true, length: 1, env: [0, 0.5, 1] }] };
    expect(voiceLevel(tl, 0.5)).toBe(0);
    expect(voiceLevel(tl, 1 + 1 / 30)).toBeCloseTo(0.5);
    expect(voiceLevel(tl, 3)).toBe(0);
  });
});

describe('layout and saved projects', () => {
  it('gives one box per option', () => {
    expect(optionBoxes(4, true)).toHaveLength(4);
    expect(optionBoxes(2, false)).toHaveLength(2);
  });

  it('fills in settings missing from older saves', () => {
    const p = fixProject({ id: 'x', title: 'Old' } as never);
    expect(p.title).toBe('Old');
    expect(p.voice.lines).toEqual({});
    expect(p.mascot.shoulder).toEqual({ x: 0.7, y: 0.56 });
  });
});
