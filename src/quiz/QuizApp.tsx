/**
 * ProDraw Quiz: paste questions, add pictures, pick a voice, watch the
 * preview and export the video.
 */
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { canExportMp4, ExportCancelled, exportFrames, type ExportProgress } from '@/services/video/videoExport';
import { defaultVoice, voicesFor } from '@/services/story/piper';
import { MASCOT_PARTS, missingPictures, MUSIC, newProject, parseSheet, pictureKey, questionPicture, SAMPLE_SHEET, videoOrder, type MascotPart, type QuizLang, type QuizProject } from './model';
import { buildTimeline, sceneAt, type QuizTimeline } from './timeline';
import { drawFrame, H, W, type Assets } from './render';
import { builtinParts, type Img } from './mascot';
import { makeVoices, missingLines, mixQuiz, QuizPlayer } from './sound';
import { deleteQuiz, lastQuizId, listQuizzes, loadQuiz, saveQuiz } from './storage';

const PREVIEW_SCALE = 2 / 3; // 1280 × 720
const makeCanvas = (w: number, h: number) => {
  const c = document.createElement('canvas');
  c.width = w;
  c.height = h;
  return c;
};
const newId = () => `quiz-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 7)}`;

function loadImage(src: string): Promise<HTMLImageElement> {
  return new Promise((res, rej) => {
    const img = new Image();
    img.onload = () => res(img);
    img.onerror = () => rej(new Error('Picture could not be read.'));
    img.src = src;
  });
}

/** Reads a picture file, made smaller when big (pictures are kept inside the quiz). */
async function readPicture(file: File, max = 1280): Promise<string> {
  const url = URL.createObjectURL(file);
  try {
    const img = await loadImage(url);
    const k = Math.min(1, max / Math.max(img.width, img.height));
    const c = makeCanvas(Math.round(img.width * k), Math.round(img.height * k));
    c.getContext('2d')!.drawImage(img, 0, 0, c.width, c.height);
    return file.type === 'image/png' || file.type === 'image/webp' || file.type === 'image/gif' ? c.toDataURL('image/png') : c.toDataURL('image/jpeg', 0.9);
  } finally {
    URL.revokeObjectURL(url);
  }
}

function download(blob: Blob, name: string) {
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = name;
  document.body.appendChild(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 2000);
}

const fileName = (s: string) => s.replace(/[^\p{L}\p{N}\- ]+/gu, '').trim().replace(/\s+/g, '-') || 'quiz';
const clock = (t: number) => `${Math.floor(t / 60)}:${String(Math.floor(t % 60)).padStart(2, '0')}`;

function useAssets(p: QuizProject | null): Assets | null {
  const builtin = useMemo(() => builtinParts(makeCanvas), []);
  const [assets, setAssets] = useState<Assets | null>(null);
  const cache = useRef(new Map<string, Img>());
  const srcs = p ? [...Object.values(p.pictures), p.background ?? '', ...Object.values(p.mascot.parts)].filter(Boolean).join('\n') : '';
  const parts = p ? JSON.stringify(p.mascot.parts) : '';
  useEffect(() => {
    if (!p) return;
    let alive = true;
    (async () => {
      const list = srcs ? srcs.split('\n') : [];
      await Promise.all(
        list.map(async (src) => {
          if (cache.current.has(src)) return;
          try {
            cache.current.set(src, await loadImage(src));
          } catch {
            /* skipped: shown as no picture */
          }
        }),
      );
      if (!alive) return;
      const mascot = { ...builtin };
      for (const [k, v] of Object.entries(p.mascot.parts)) {
        const img = v ? cache.current.get(v) : undefined;
        if (img) mascot[k as MascotPart] = img;
      }
      setAssets({ images: new Map(cache.current), mascot, makeCanvas });
    })();
    return () => {
      alive = false;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [srcs, parts, builtin, !!p]);
  return assets;
}

export function QuizApp() {
  const [p, setP] = useState<QuizProject | null>(null);
  const [saved, setSaved] = useState<{ id: string; title: string; updated: number }[]>([]);
  const [note, setNote] = useState('');

  // Open the last quiz (or start one).
  useEffect(() => {
    (async () => {
      const id = lastQuizId();
      const last = id ? await loadQuiz(id).catch(() => null) : null;
      setP(last ?? newProject(newId()));
      setSaved(await listQuizzes().catch(() => []));
    })();
  }, []);

  // Autosave.
  useEffect(() => {
    if (!p) return;
    const t = setTimeout(() => {
      saveQuiz(p)
        .then(() => listQuizzes())
        .then(setSaved)
        .catch(() => setNote('Could not save in this browser (storage may be full).'));
    }, 600);
    return () => clearTimeout(t);
  }, [p]);

  const update = useCallback((f: (p: QuizProject) => QuizProject) => setP((cur) => (cur ? { ...f(cur), updated: Date.now() } : cur)), []);
  const assets = useAssets(p);
  const tl = useMemo(() => (p ? buildTimeline(p, (q) => questionPicture(p, q)) : null), [p]);
  if (!p || !tl) return <div className="qz-loading">Loading…</div>;

  return (
    <div className="qz">
      <header className="qz-top">
        <a className="qz-back" href="./" title="Back to the drawing editor">
          ← ProDraw Studio
        </a>
        <span className="qz-brand">Quiz videos</span>
        <span className="qz-game">Game: 4-option GK</span>
        <div className="qz-grow" />
        <select
          aria-label="Open a saved quiz"
          value={p.id}
          onChange={async (e) => {
            const next = await loadQuiz(e.target.value);
            if (next) setP(next);
          }}
        >
          {!saved.some((s) => s.id === p.id) && <option value={p.id}>{p.title || 'Quiz'}</option>}
          {saved.map((s) => (
            <option key={s.id} value={s.id}>
              {s.title || 'Quiz'}
            </option>
          ))}
        </select>
        <button type="button" className="btn" onClick={() => setP({ ...newProject(newId()), sheet: '' })}>
          New quiz
        </button>
        <button
          type="button"
          className="btn danger"
          onClick={async () => {
            if (!confirm(`Delete "${p.title}"? This cannot be undone.`)) return;
            await deleteQuiz(p.id).catch(() => undefined);
            const list = await listQuizzes().catch(() => []);
            setSaved(list);
            const next = list[0] ? await loadQuiz(list[0].id) : null;
            setP(next ?? newProject(newId()));
          }}
        >
          Delete
        </button>
      </header>
      {note && (
        <div className="qz-note" onClick={() => setNote('')}>
          {note}
        </div>
      )}
      <div className="qz-main">
        <aside className="qz-side">
          <QuestionsPanel p={p} update={update} />
          <PicturesPanel p={p} update={update} />
          <LookPanel p={p} update={update} />
          <VoicePanel p={p} update={update} />
          <MascotPanel p={p} update={update} />
        </aside>
        <section className="qz-stage">
          {assets ? <Preview p={p} tl={tl} assets={assets} /> : <div className="qz-loading">Loading pictures…</div>}
          {assets && <ExportPanel p={p} tl={tl} assets={assets} />}
        </section>
      </div>
    </div>
  );
}

type PanelProps = { p: QuizProject; update: (f: (p: QuizProject) => QuizProject) => void };

function Panel({ title, children, open = true }: { title: string; children: React.ReactNode; open?: boolean }) {
  return (
    <details className="qz-panel" open={open}>
      <summary>{title}</summary>
      <div className="qz-panel-body">{children}</div>
    </details>
  );
}

function QuestionsPanel({ p, update }: PanelProps) {
  const { questions, problems } = useMemo(() => parseSheet(p.sheet), [p.sheet]);
  const counts = { easy: 0, medium: 0, hard: 0 };
  questions.forEach((q) => counts[q.round]++);
  return (
    <Panel title="1. Questions">
      <p className="qz-help">
        Paste rows from Google Sheets or Excel, one question per row: <b>round</b> (easy, medium or hard), <b>question</b>, options <b>A, B, C, D</b>, the <b>answer</b> (A to D) and a <b>picture</b> name. Easy questions come first, then medium, then hard.
      </p>
      <textarea className="qz-sheet" data-testid="quiz-sheet" spellCheck={false} value={p.sheet} onChange={(e) => update((q) => ({ ...q, sheet: e.target.value }))} placeholder={SAMPLE_SHEET} />
      <div className="qz-row">
        <span className={questions.length ? 'qz-ok' : 'qz-warn'} data-testid="quiz-count">
          {questions.length} questions ({counts.easy} easy, {counts.medium} medium, {counts.hard} hard)
        </span>
        <div className="qz-grow" />
        <button type="button" className="btn" onClick={() => update((q) => ({ ...q, sheet: SAMPLE_SHEET }))}>
          Sample questions
        </button>
      </div>
      {problems.length > 0 && (
        <ul className="qz-problems">
          {problems.slice(0, 8).map((x) => (
            <li key={x.row}>{x.message}</li>
          ))}
          {problems.length > 8 && <li>…and {problems.length - 8} more.</li>}
        </ul>
      )}
    </Panel>
  );
}

function PicturesPanel({ p, update }: PanelProps) {
  const input = useRef<HTMLInputElement>(null);
  const [busy, setBusy] = useState(false);
  const questions = useMemo(() => videoOrder(parseSheet(p.sheet).questions), [p.sheet]);
  const missing = missingPictures(p, questions);
  const add = async (files: FileList | File[]) => {
    setBusy(true);
    const got: Record<string, string> = {};
    for (const f of [...files].filter((f) => f.type.startsWith('image/'))) got[pictureKey(f.name)] = await readPicture(f);
    update((q) => ({ ...q, pictures: { ...q.pictures, ...got } }));
    setBusy(false);
  };
  return (
    <Panel title="2. Pictures">
      <p className="qz-help">Name each picture like the picture column (lion.jpg for "lion"). With no picture name, a picture named like the answer is used. A question with no picture shows its options in a grid.</p>
      <div
        className="qz-drop"
        onDragOver={(e) => e.preventDefault()}
        onDrop={(e) => {
          e.preventDefault();
          void add(e.dataTransfer.files);
        }}
        onClick={() => input.current?.click()}
      >
        {busy ? 'Adding…' : 'Drop pictures here, or click to pick them'}
      </div>
      <input ref={input} type="file" accept="image/*" multiple hidden data-testid="quiz-pictures" onChange={(e) => e.target.files && void add(e.target.files)} />
      {missing.length > 0 && <p className="qz-warn">Not added yet: {missing.join(', ')}</p>}
      <div className="qz-thumbs">
        {Object.entries(p.pictures).map(([k, src]) => (
          <figure key={k}>
            <img src={src} alt={k} />
            <figcaption>{k}</figcaption>
            <button
              type="button"
              title="Remove"
              onClick={() =>
                update((q) => {
                  const pictures = { ...q.pictures };
                  delete pictures[k];
                  return { ...q, pictures };
                })
              }
            >
              ×
            </button>
          </figure>
        ))}
      </div>
    </Panel>
  );
}

function LookPanel({ p, update }: PanelProps) {
  const bg = useRef<HTMLInputElement>(null);
  return (
    <Panel title="3. Look">
      <label className="qz-field">
        <span>Video title</span>
        <input value={p.title} onChange={(e) => update((q) => ({ ...q, title: e.target.value }))} />
      </label>
      <div className="qz-field">
        <span>Background</span>
        <div className="qz-row">
          <input type="color" value={p.colours[0]} aria-label="Background colour 1" onChange={(e) => update((q) => ({ ...q, colours: [e.target.value, q.colours[1]] }))} />
          <input type="color" value={p.colours[1]} aria-label="Background colour 2" onChange={(e) => update((q) => ({ ...q, colours: [q.colours[0], e.target.value] }))} />
          <button type="button" className="btn" onClick={() => bg.current?.click()}>
            {p.background ? 'Change picture' : 'Use a picture'}
          </button>
          {p.background && (
            <button type="button" className="btn" onClick={() => update((q) => ({ ...q, background: null }))}>
              Colours only
            </button>
          )}
        </div>
        <input ref={bg} type="file" accept="image/*" hidden onChange={async (e) => {
          const f = e.target.files?.[0];
          if (f) {
            const src = await readPicture(f, 1920);
            update((q) => ({ ...q, background: src }));
          }
        }} />
      </div>
      <label className="qz-field">
        <span>Time to think: {p.thinkTime} s</span>
        <input type="range" min={3} max={10} step={1} value={p.thinkTime} onChange={(e) => update((q) => ({ ...q, thinkTime: Number(e.target.value) }))} />
      </label>
      <label className="qz-field">
        <span>Music</span>
        <select value={p.music} onChange={(e) => update((q) => ({ ...q, music: e.target.value }))}>
          {MUSIC.map((m) => (
            <option key={m.src} value={m.src}>
              {m.name}
            </option>
          ))}
        </select>
      </label>
    </Panel>
  );
}

function VoicePanel({ p, update }: PanelProps) {
  const [state, setState] = useState<{ busy: boolean; text: string }>({ busy: false, text: '' });
  const ctl = useRef<AbortController | null>(null);
  const missing = missingLines(p).length;
  const total = missing + Object.keys(p.voice.lines).length;
  return (
    <Panel title="4. Voice">
      <label className="qz-check">
        <input type="checkbox" checked={p.voice.on} onChange={(e) => update((q) => ({ ...q, voice: { ...q.voice, on: e.target.checked } }))} /> Read the questions and answers aloud
      </label>
      <div className="qz-row">
        <select
          aria-label="Language"
          value={p.voice.lang}
          onChange={(e) => {
            const lang = e.target.value as QuizLang;
            update((q) => ({ ...q, voice: { ...q.voice, lang, voice: defaultVoice(lang) } }));
          }}
        >
          <option value="en">English</option>
          <option value="hi">हिन्दी (Hindi)</option>
        </select>
        <select aria-label="Voice" value={p.voice.voice} onChange={(e) => update((q) => ({ ...q, voice: { ...q.voice, voice: e.target.value } }))}>
          {voicesFor(p.voice.lang).map((v) => (
            <option key={v.id} value={v.id}>
              {v.name}
            </option>
          ))}
        </select>
      </div>
      <p className="qz-help">
        {missing ? `${missing} line${missing === 1 ? '' : 's'} still need a voice.` : 'Every line has its voice.'} The voice is made on this computer, free. The first time, it downloads once (about 160 MB) and then works offline. Change a question and only that line is made again.
      </p>
      <div className="qz-row">
        {!state.busy ? (
          <button
            type="button"
            className="btn primary"
            disabled={!missing || !p.voice.on}
            onClick={async () => {
              ctl.current = new AbortController();
              setState({ busy: true, text: 'Starting…' });
              try {
                await makeVoices(
                  p,
                  (_d, _t, text) => setState({ busy: true, text }),
                  (lines) => update((q) => ({ ...q, voice: { ...q.voice, lines } })),
                  ctl.current.signal,
                );
                setState({ busy: false, text: ctl.current.signal.aborted ? 'Stopped.' : 'Voices ready.' });
              } catch (e) {
                setState({ busy: false, text: `The voice could not be made: ${e instanceof Error ? e.message : String(e)}` });
              }
            }}
          >
            Make voices ({missing})
          </button>
        ) : (
          <button type="button" className="btn" onClick={() => ctl.current?.abort()}>
            Stop
          </button>
        )}
        <span className="qz-muted">{state.text || `${total - missing} of ${total} ready`}</span>
      </div>
    </Panel>
  );
}

function MascotPanel({ p, update }: PanelProps) {
  const input = useRef<HTMLInputElement>(null);
  const [part, setPart] = useState<MascotPart>('body');
  return (
    <Panel title="5. Mascot" open={false}>
      <label className="qz-check">
        <input type="checkbox" checked={p.mascot.on} onChange={(e) => update((q) => ({ ...q, mascot: { ...q.mascot, on: e.target.checked } }))} /> Show the mascot
      </label>
      <p className="qz-help">
        To use your own character, draw it on one page (for example 400 × 400), then save each part as its own transparent PNG of that same size. The mouth changes with the voice, the eyes blink, and the arm turns at the shoulder. Parts you don't add stay as the built-in ones.
      </p>
      <div className="qz-parts">
        {MASCOT_PARTS.map((m) => (
          <div key={m.id} className="qz-part" title={m.hint}>
            <div className="qz-part-pic">{p.mascot.parts[m.id] ? <img src={p.mascot.parts[m.id]} alt={m.name} /> : <span>built-in</span>}</div>
            <span>{m.name}</span>
            <div className="qz-row">
              <button
                type="button"
                className="btn"
                onClick={() => {
                  setPart(m.id);
                  input.current?.click();
                }}
              >
                Pick
              </button>
              {p.mascot.parts[m.id] && (
                <button
                  type="button"
                  className="btn"
                  onClick={() =>
                    update((q) => {
                      const parts = { ...q.mascot.parts };
                      delete parts[m.id];
                      return { ...q, mascot: { ...q.mascot, parts } };
                    })
                  }
                >
                  Reset
                </button>
              )}
            </div>
          </div>
        ))}
      </div>
      <input
        ref={input}
        type="file"
        accept="image/png,image/webp"
        hidden
        onChange={async (e) => {
          const f = e.target.files?.[0];
          e.target.value = '';
          if (!f) return;
          const src = await readPicture(f, 800);
          update((q) => ({ ...q, mascot: { ...q.mascot, parts: { ...q.mascot.parts, [part]: src } } }));
        }}
      />
      <div className="qz-row">
        <label className="qz-field">
          <span>Shoulder across: {Math.round(p.mascot.shoulder.x * 100)}%</span>
          <input type="range" min={0} max={1} step={0.01} value={p.mascot.shoulder.x} onChange={(e) => update((q) => ({ ...q, mascot: { ...q.mascot, shoulder: { ...q.mascot.shoulder, x: Number(e.target.value) } } }))} />
        </label>
        <label className="qz-field">
          <span>Shoulder down: {Math.round(p.mascot.shoulder.y * 100)}%</span>
          <input type="range" min={0} max={1} step={0.01} value={p.mascot.shoulder.y} onChange={(e) => update((q) => ({ ...q, mascot: { ...q.mascot, shoulder: { ...q.mascot.shoulder, y: Number(e.target.value) } } }))} />
        </label>
      </div>
    </Panel>
  );
}

function sceneName(tl: QuizTimeline, i: number): string {
  const s = tl.scenes[i];
  if (s.kind === 'intro') return 'Intro';
  if (s.kind === 'outro') return 'Ending';
  if (s.kind === 'round') return `${s.round[0].toUpperCase()}${s.round.slice(1)} round`;
  return `Q${s.n}`;
}

function Preview({ p, tl, assets }: { p: QuizProject; tl: QuizTimeline; assets: Assets }) {
  const canvas = useRef<HTMLCanvasElement>(null);
  const [time, setTime] = useState(0);
  const [playing, setPlaying] = useState(false);
  const player = useRef(new QuizPlayer());
  const scratch = useRef<[HTMLCanvasElement, HTMLCanvasElement] | null>(null);
  const live = useRef({ p, tl, assets });
  live.current = { p, tl, assets };
  const pw = Math.round(W * PREVIEW_SCALE);
  const ph = Math.round(H * PREVIEW_SCALE);
  const paint = useCallback(
    (t: number) => {
      const c = canvas.current?.getContext('2d');
      if (!c) return;
      scratch.current ??= [makeCanvas(pw, ph), makeCanvas(pw, ph)];
      const { p, tl, assets } = live.current;
      drawFrame(c, p, tl, assets, t, PREVIEW_SCALE, () => scratch.current!);
    },
    [pw, ph],
  );
  useEffect(() => {
    if (!playing) paint(time);
  }, [p, tl, assets, time, playing, paint]);

  const run = useRef(0);
  const stop = useCallback(() => {
    run.current++;
    player.current.stop();
    setPlaying(false);
  }, []);
  useEffect(() => () => player.current.stop(), []);

  const play = useCallback(async () => {
    const id = ++run.current;
    const from = time >= tl.duration - 0.05 ? 0 : time;
    setPlaying(true);
    const { ctx, startedAt } = await player.current.play(tl.sounds, from, tl.duration);
    const step = () => {
      if (id !== run.current) return;
      const t = Math.max(from, from + (ctx.currentTime - startedAt));
      if (t >= live.current.tl.duration) {
        setTime(live.current.tl.duration);
        stop();
        return;
      }
      paint(t);
      setTime(t);
      requestAnimationFrame(step);
    };
    if (id === run.current) requestAnimationFrame(step);
    else player.current.stop();
  }, [time, tl, paint, stop]);

  useEffect(() => {
    const key = (e: KeyboardEvent) => {
      if (e.code !== 'Space' || (e.target as HTMLElement).closest('input, textarea, select, button')) return;
      e.preventDefault();
      if (playing) stop();
      else void play();
    };
    window.addEventListener('keydown', key);
    return () => window.removeEventListener('keydown', key);
  }, [playing, play, stop]);

  const now = sceneAt(tl, time);
  return (
    <div className="qz-preview">
      <canvas ref={canvas} width={pw} height={ph} data-testid="quiz-canvas" />
      <div className="qz-row qz-controls">
        <button type="button" className="btn primary" data-testid="quiz-play" onClick={() => (playing ? stop() : void play())}>
          {playing ? 'Pause' : 'Play'}
        </button>
        <input
          type="range"
          className="qz-grow"
          min={0}
          max={tl.duration}
          step={0.01}
          value={time}
          aria-label="Time"
          data-testid="quiz-time"
          onChange={(e) => {
            stop();
            setTime(Number(e.target.value));
          }}
        />
        <span className="qz-muted">
          {clock(time)} / {clock(tl.duration)}
        </span>
      </div>
      <div className="qz-scenes">
        {tl.scenes.map((s, i) => (
          <button
            key={i}
            type="button"
            className={i === now ? 'on' : ''}
            onClick={() => {
              stop();
              setTime(s.kind === 'question' ? s.start + s.times.think + 1 : s.start + 1.5);
            }}
          >
            {sceneName(tl, i)}
          </button>
        ))}
      </div>
      {p.voice.on && missingLines(p).length > 0 && <p className="qz-warn">Some lines have no voice yet, so their timing is guessed. Press "Make voices" to hear them.</p>}
    </div>
  );
}

function ExportPanel({ p, tl, assets }: { p: QuizProject; tl: QuizTimeline; assets: Assets }) {
  const [height, setHeight] = useState<720 | 1080>(1080);
  const [mp4, setMp4] = useState<boolean | null>(null);
  const [prog, setProg] = useState<ExportProgress | null>(null);
  const [msg, setMsg] = useState('');
  const ctl = useRef<AbortController | null>(null);
  const width = Math.round((W / H) * height);
  useEffect(() => {
    canExportMp4(width, height, 30, 8_000_000)
      .then(setMp4)
      .catch(() => setMp4(false));
  }, [width, height]);
  const go = async () => {
    ctl.current = new AbortController();
    setMsg('');
    const scale = height / H;
    const scratch: [HTMLCanvasElement, HTMLCanvasElement] = [makeCanvas(width, height), makeCanvas(width, height)];
    try {
      const res = await exportFrames(
        {
          width,
          height,
          fps: 30,
          duration: tl.duration,
          bitrate: height >= 1080 ? 8_000_000 : 5_000_000,
          container: mp4 ? 'mp4' : 'webm',
          sound: tl.sounds.length ? () => mixQuiz(tl.sounds, tl.duration) : undefined,
          drawFrame: (c, t) => drawFrame(c.getContext('2d')!, p, tl, assets, t, scale, () => scratch),
        },
        setProg,
        ctl.current.signal,
      );
      download(res.blob, `${fileName(p.title)}-${res.height}p.${mp4 ? 'mp4' : 'webm'}`);
      setMsg(`Saved: ${res.width} × ${res.height}, ${clock(tl.duration)}${res.audio ? '' : ', no sound'}.${res.audioWarning ? ` ${res.audioWarning}` : ''}`);
    } catch (e) {
      setMsg(e instanceof ExportCancelled ? 'Export cancelled.' : `Export failed: ${e instanceof Error ? e.message : String(e)}`);
    } finally {
      setProg(null);
    }
  };
  const pct = prog ? Math.round((prog.frame / Math.max(1, prog.frames)) * 100) : 0;
  return (
    <div className="qz-export">
      <div className="qz-row">
        <b>Export video</b>
        <select aria-label="Quality" value={height} onChange={(e) => setHeight(Number(e.target.value) as 720 | 1080)}>
          <option value={1080}>1080p (Full HD)</option>
          <option value={720}>720p</option>
        </select>
        <span className="qz-muted">{mp4 === null ? '' : mp4 ? 'MP4' : 'WebM (this browser cannot make MP4)'}</span>
        <div className="qz-grow" />
        {prog ? (
          <button type="button" className="btn" onClick={() => ctl.current?.abort()}>
            Cancel
          </button>
        ) : (
          <button type="button" className="btn primary" data-testid="quiz-export" disabled={!tl.questions.length || mp4 === null} onClick={() => void go()}>
            Export {clock(tl.duration)} video
          </button>
        )}
      </div>
      {prog && (
        <div className="qz-progress">
          <div style={{ width: `${pct}%` }} />
          <span>{prog.phase === 'sound' ? 'Mixing the sound…' : prog.phase === 'finishing' ? 'Finishing…' : `Making frames: ${pct}%`}</span>
        </div>
      )}
      {msg && <p className="qz-muted" data-testid="quiz-export-msg">{msg}</p>}
    </div>
  );
}

