/**
 * Story panel: a line of story for each step (a shape being drawn or coloured),
 * said by a free voice made in the browser, or by your own recorded voice.
 * Each step waits for its voice, and the voice moves with its shape.
 */
import { useEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import type { Id, StoryLine, StorySettings } from '@/types/document';
import { useDocument, useUi } from '@/stores/hooks';
import { toast } from '@/stores/uiStore';
import { PEN_START, shapeSteps, storyOf, storySteps, voiceReady, type StoryStep } from '@/engine/story/story';
import { AUDIO_ACCEPT, loadSource, VoiceRecorder } from '@/services/audio/audioSources';
import { previewSound } from '@/services/audio/audioPlayer';
import { voiceDownloaded, voiceInfo, voiceChoices, type VoiceInfo } from '@/services/story/piper';
import { PC_SETUP_FILE, PC_STYLES, pcHealth, type PcHealth } from '@/services/story/pcVoice';
import { pause, play, seek } from '@/engine/animation/playback';
import * as story from '@/app/storyCommands';
import { parsePlainLines, parseScript, stepListText } from '@/engine/story/script';
import { Select, Slider } from '../common/Fields';
import { Icon } from '../common/Icon';
import { closeDialog, Dialog } from './Dialogs';
import { VoiceEditor } from './VoiceEditor';
import type { EditedVoice } from '@/engine/story/voiceEdit';

const sec = (t: number) => `${t.toFixed(1)} s`;

/** The steps with their numbers (the wrong-colour joke has none). */
export function numbered(steps: StoryStep[]): { st: StoryStep; n: number }[] {
  let n = 0;
  return steps.map((st) => ({ st, n: st.joke || st.pen ? 0 : ++n }));
}

/** Plays one line's voice; a second tap stops it. */
export function useListen() {
  const stopRef = useRef<(() => void) | null>(null);
  const [playing, setPlaying] = useState<Id | null>(null);
  const stop = () => {
    stopRef.current?.();
    stopRef.current = null;
    setPlaying(null);
  };
  useEffect(() => stop, []);
  const toggle = async (id: Id, src: string, volume: number) => {
    const was = playing;
    stop();
    if (was === id) return;
    try {
      const buf = await loadSource(src);
      const s = await previewSound(buf, 0, volume, buf.duration);
      const timer = setTimeout(() => setPlaying((p) => (p === id ? null : p)), buf.duration * 1000 + 100);
      stopRef.current = () => {
        clearTimeout(timer);
        s();
      };
      setPlaying(id);
    } catch (e) {
      toast((e as Error).message, 'error');
    }
  };
  return { playing, toggle };
}

/** The text box: saved when you leave it (one undo step). */
function LineText({ id, value, lang }: { id: Id; value: string; lang: StorySettings['lang'] }) {
  const [text, setText] = useState(value);
  useEffect(() => setText(value), [value]);
  return (
    <textarea
      className="story-text"
      data-testid="story-text"
      rows={1}
      lang={lang}
      value={text}
      maxLength={200}
      placeholder="No line here (quiet step)"
      onChange={(e) => setText(e.target.value)}
      onBlur={() => story.setLineText(id, text.trim())}
      onKeyDown={(e) => {
        if (e.key === 'Enter' && !e.shiftKey) {
          e.preventDefault();
          (e.target as HTMLTextAreaElement).blur();
        }
      }}
    />
  );
}

function MicButton({ id, rec, setRec }: { id: Id; rec: { id: Id; r: VoiceRecorder } | null; setRec: (r: { id: Id; r: VoiceRecorder } | null) => void }) {
  const mine = rec?.id === id;
  const start = async () => {
    const r = new VoiceRecorder();
    try {
      await r.start();
      setRec({ id, r });
    } catch (e) {
      toast((e as Error).message, 'error');
    }
  };
  const stop = async () => {
    if (!rec) return;
    try {
      await story.setLineRecording(id, await rec.r.stop());
    } catch (e) {
      toast((e as Error).message, 'error');
    } finally {
      setRec(null);
    }
  };
  if (!VoiceRecorder.supported()) return null;
  return (
    <button type="button" className={`icon-btn ${mine ? 'recording' : ''}`} disabled={!!rec && !mine} onClick={mine ? stop : start} title={mine ? 'Stop recording' : 'Record my own voice for this step'} aria-label={mine ? 'Stop recording' : 'Record my voice'}>
      <Icon name={mine ? 'stop' : 'mic'} size={12} />
    </button>
  );
}

export function StepRow({ n, step, line, s, listen, rec, setRec, extra }: { extra?: ReactNode; n: number; step: StoryStep; line: StoryLine | undefined; s: StorySettings; listen: ReturnType<typeof useListen>; rec: { id: Id; r: VoiceRecorder } | null; setRec: (r: { id: Id; r: VoiceRecorder } | null) => void }) {
  const ready = voiceReady(s, line);
  const mic = line?.audio?.from === 'mic' || line?.audio?.from === 'file';
  const status = ready ? (mic ? `My voice ${sec(line!.audio!.length)}` : `Voice ${sec(line!.audio!.length)}`) : line?.text.trim() ? 'Needs voice' : '';
  return (
    <div className={`story-row ${ready ? 'ready' : ''} ${step.pen ? 'pen' : ''}`} data-testid="story-row" data-phase={step.phase}>
      <button
        type="button"
        className="story-step"
        title="Play the video from this step"
        onClick={() => {
          pause();
          seek(Math.max(0, step.start - 0.3));
          play();
        }}
      >
        <span className="story-dot" style={{ background: step.colour ?? 'transparent' }} />
        {step.id === PEN_START ? 'Pen starts' : step.pen ? (step.pen === 'pen' ? 'Pen says' : 'Brush says') : step.joke ? 'Wrong colour' : `${n}. ${step.phase === 'draw' ? 'Draw' : 'Colour'}`}
      </button>
      {extra}
      <LineText id={step.id} value={line?.text ?? ''} lang={s.lang} />
      <span className={`story-status small ${ready ? 'ok' : 'muted'}`}>{status}</span>
      {ready && (
        <button type="button" className="icon-btn" onClick={() => listen.toggle(step.id, line!.audio!.src, s.volume)} aria-label="Listen" title="Listen">
          <Icon name={listen.playing === step.id ? 'stop' : 'play'} size={12} />
        </button>
      )}
      <MicButton id={step.id} rec={rec} setRec={setRec} />
      {line?.audio && (
        <button type="button" className="icon-btn" onClick={() => story.clearLineVoice(step.id)} aria-label="Remove voice" title="Remove this voice">
          <Icon name="trash" size={12} />
        </button>
      )}
    </div>
  );
}

/** PC voice: is the helper running, your voice clip, and how lively. */
function PcVoicePanel({ s, listen }: { s: StorySettings; listen: ReturnType<typeof useListen> }) {
  const [health, setHealth] = useState<PcHealth | null>(null);
  const [rec, setRec] = useState<VoiceRecorder | null>(null);
  const [secs, setSecs] = useState(0);
  const check = () => {
    setHealth(null);
    pcHealth().then(setHealth);
  };
  useEffect(check, []);
  useEffect(() => () => rec?.cancel(), [rec]);
  useEffect(() => {
    if (!rec) return;
    const t0 = Date.now();
    const t = setInterval(() => setSecs(Math.floor((Date.now() - t0) / 1000)), 250);
    return () => clearInterval(t);
  }, [rec]);
  const use = async (clip: { src: string } | null) => {
    try {
      await story.setPcRef(clip);
    } catch (e) {
      toast((e as Error).message, 'error');
    }
  };
  const record = async () => {
    if (rec) {
      const r = rec;
      setRec(null);
      try {
        await use(await r.stop());
      } catch (e) {
        toast((e as Error).message, 'error');
      }
      return;
    }
    const r = new VoiceRecorder();
    try {
      await r.start();
      setSecs(0);
      setRec(r);
    } catch (e) {
      toast((e as Error).message, 'error');
    }
  };
  const ref = s.pc?.ref;
  return (
    <div className="pc-voice" data-testid="pc-voice">
      <div className="row wrap">
        <span className={`small ${health?.ok ? 'ok' : 'muted'}`} data-testid="pc-status">
          {health === null ? 'Looking for the PC voice…' : health.ok ? `PC voice is ready (${(health.device ?? 'cpu').toUpperCase()}).` : 'PC voice is not running.'}
        </span>
        <button type="button" className="btn small" onClick={check}>
          Check again
        </button>
        <a className="btn small" href={PC_SETUP_FILE} download data-testid="pc-setup">
          Get the PC voice (Windows setup)
        </a>
      </div>
      {health && !health.ok && (
        <p className="note">
          One time: download the setup, double-click it, and wait until it says DONE (about 30 minutes). Then each time: double-click <b>Start ProDraw Voice</b> on your Desktop and keep its window open. If the browser asks to reach apps on this device, click Allow.
        </p>
      )}
      <div className="row wrap">
        <span className="small">My voice clip (about 10 seconds):</span>
        {VoiceRecorder.supported() && (
          <button type="button" className={`btn small ${rec ? 'recording' : ''}`} onClick={record} data-testid="pc-record">
            <Icon name={rec ? 'stop' : 'mic'} size={12} /> {rec ? `Stop (${secs} s)` : ref ? 'Record again' : 'Record'}
          </button>
        )}
        <label className="btn small">
          Use a sound file
          <input
            type="file"
            accept="audio/*"
            hidden
            data-testid="pc-file"
            onChange={async (e) => {
              const f = e.target.files?.[0];
              e.target.value = '';
              if (!f) return;
              try {
                const src = await new Promise<string>((res, rej) => {
                  const fr = new FileReader();
                  fr.onload = () => res(String(fr.result));
                  fr.onerror = () => rej(new Error('Could not read the file.'));
                  fr.readAsDataURL(f);
                });
                await use({ src });
              } catch (err) {
                toast((err as Error).message, 'error');
              }
            }}
          />
        </label>
        {ref ? (
          <>
            <button type="button" className="icon-btn" onClick={() => listen.toggle('pc-ref', ref.src, 1)} aria-label="Listen to my clip" title="Listen to my clip">
              <Icon name={listen.playing === 'pc-ref' ? 'stop' : 'play'} size={12} />
            </button>
            <span className="small ok" data-testid="pc-ref">{sec(ref.length)} clip</span>
            <button type="button" className="icon-btn" onClick={() => use(null)} aria-label="Remove my clip" title="Use the built-in voice instead">
              <Icon name="trash" size={12} />
            </button>
          </>
        ) : (
          <span className="small muted">No clip: it uses its own built-in voice.</span>
        )}
      </div>
      {rec && <p className="note">Read something happy, like a story for kids, in a quiet room. Stop after about 10 seconds.</p>}
      <Select label="Style" value={String(s.pc?.expressive ?? 0.5)} options={PC_STYLES.map((x) => ({ value: String(x.value), label: x.label }))} onChange={(v) => story.setPcExpressive(Number(v))} />
    </div>
  );
}

const readFile = (f: Blob) =>
  new Promise<string>((res, rej) => {
    const fr = new FileReader();
    fr.onload = () => res(String(fr.result));
    fr.onerror = () => rej(new Error('Could not read the file.'));
    fr.readAsDataURL(f);
  });

/**
 * Own voice file: copy the step list, make one voice file outside the app,
 * then give it here with a script of times ("0:03 First draw a big circle").
 */
/** The voice file and its edits stay while the app is open (closing the panel keeps them). */
const kept: { voice: { src: string; name: string; length: number } | null; script: string; ed: EditedVoice | null; undo: EditedVoice[]; missed: number } = {
  voice: null,
  script: '',
  ed: null,
  undo: [],
  missed: 0,
};

function VoiceFilePanel({ steps, s, listen }: { steps: StoryStep[]; s: StorySettings; listen: ReturnType<typeof useListen> }) {
  const [voice, setVoiceRaw] = useState(kept.voice);
  const [script, setScriptRaw] = useState(kept.script);
  const [ed, setEdRaw] = useState(kept.ed);
  const [undo, setUndoRaw] = useState(kept.undo);
  const [busy, setBusy] = useState(false);
  const [showList, setShowList] = useState(false);
  const liveRef = useRef<EditedVoice | null>(null);
  const setVoice = (x: typeof voice) => setVoiceRaw((kept.voice = x));
  const setScript = (x: string) => setScriptRaw((kept.script = x));
  const setEd = (x: EditedVoice | null) => setEdRaw((kept.ed = x));
  const setUndo = (x: EditedVoice[]) => setUndoRaw((kept.undo = x));
  const list = stepListText(steps, s.lang);
  const pieces = steps.filter((st) => s.lines[st.id]?.audio?.from === 'file').length;
  const markStep = useMemo(() => (ed?.marks.length ? story.markSteps(ed) : []), [ed, steps]);
  // The lines on the wave are from an older script: find them again.
  const stale = useMemo(() => {
    if (!ed?.marks.length || !script.trim()) return false;
    const timed = parseScript(script);
    const texts = (timed.length ? timed : parsePlainLines(script)).map((l) => l.text);
    return texts.length < ed.marks.length || ed.marks.some((m, i) => m.text !== texts[i]);
  }, [ed, script]);
  const copy = async () => {
    try {
      await navigator.clipboard.writeText(list);
      toast('Step list copied. Write one voice line for each draw step.', 'success');
    } catch {
      setShowList(true);
    }
  };
  const edit = (next: EditedVoice, _label: string, live?: boolean) => {
    if (!ed) return;
    // While a mark is dragged, the voice from before the drag is the one undo step.
    if (live) {
      liveRef.current ??= ed;
      setEd(next);
      return;
    }
    setUndo([...undo.slice(-29), liveRef.current ?? ed]);
    liveRef.current = null;
    setEd(next);
  };
  const findLines = () => {
    if (!ed) return null;
    try {
      const { marks, missed } = story.findVoiceMarks(ed, script);
      kept.missed = missed;
      const next = { ...ed, marks };
      setUndo([...undo.slice(-29), ed]);
      setEd(next);
      if (missed) toast(`${missed} lines found no pause in the voice. Drag the marks, or add a short pause between lines.`, 'info');
      return next;
    } catch (e) {
      toast((e as Error).message, 'error');
      return null;
    }
  };
  const put = async () => {
    if (!ed) return;
    const v = ed.marks.length && !stale ? ed : findLines();
    if (!v) return;
    setBusy(true);
    try {
      const r = await story.applyEditedVoice(v, kept.missed);
      toast(`Put your voice on ${r.placed} steps.${r.unused ? ` ${r.unused} lines had no step and were left out.` : ''} Press Play.`, 'success');
    } catch (e) {
      toast((e as Error).message, 'error');
    } finally {
      setBusy(false);
    }
  };
  return (
    <details className="voice-file" data-testid="voice-file" open={kept.voice ? true : undefined}>
      <summary>My own voice file (auto timing){pieces ? ` · on ${pieces} steps` : ''}</summary>
      <p className="note">
        1. Copy the step list and write one line for each draw step. 2. Make the voice outside the app (one sound file, for example ElevenLabs), with a short pause between lines. 3. Give the file here and paste your lines. <b>No times needed</b>: the app finds where each line starts by itself. Put a step number to pick the step: <b>5. Now colour the sun</b>. You can still write times (<b>0:03 First draw a big circle</b>) or give a subtitle file (.srt). 4. Fix the voice in the editor if you want (cut a mistake, trim the quiet ends, move a line's start).
      </p>
      <div className="row wrap">
        <button type="button" className="btn small" onClick={copy} data-testid="copy-steps">
          Copy step list
        </button>
        <button type="button" className="btn small" onClick={() => setShowList(!showList)}>
          {showList ? 'Hide list' : 'Show list'}
        </button>
      </div>
      {showList && <textarea className="story-text" readOnly rows={Math.min(8, steps.length)} value={list} data-testid="step-list" onFocus={(e) => e.target.select()} />}
      <div className="row wrap">
        <label className="btn small">
          {voice ? 'Change voice file' : 'Pick voice file'}
          <input
            type="file"
            accept={AUDIO_ACCEPT}
            hidden
            data-testid="voice-file-input"
            onChange={async (e) => {
              const f = e.target.files?.[0];
              e.target.value = '';
              if (!f) return;
              try {
                const src = await readFile(f);
                const buf = await loadSource(src);
                const v = await story.loadVoiceForEdit(src);
                setVoice({ src, name: f.name, length: buf.duration });
                setUndo([]);
                setEd(v);
              } catch (err) {
                toast((err as Error).message, 'error');
              }
            }}
          />
        </label>
        {voice && (
          <>
            <button type="button" className="icon-btn" onClick={() => listen.toggle('voice-file', voice.src, s.volume)} aria-label="Listen to the file as it came" title="Listen to the file as it came">
              <Icon name={listen.playing === 'voice-file' ? 'stop' : 'play'} size={12} />
            </button>
            <span className="small ok">{voice.name} ({sec(voice.length)})</span>
          </>
        )}
        <label className="btn small">
          Pick script file
          <input
            type="file"
            accept=".txt,.srt,.vtt,text/plain"
            hidden
            data-testid="script-file-input"
            onChange={async (e) => {
              const f = e.target.files?.[0];
              e.target.value = '';
              if (f) setScript(await f.text());
            }}
          />
        </label>
      </div>
      <textarea className="story-text script-box" rows={5} value={script} placeholder={'First draw a big circle\nNow the sun rays\nTwo little eyes'} onChange={(e) => setScript(e.target.value)} data-testid="script-text" />
      {ed && (
        <>
          <div className="row wrap">
            <button type="button" className="btn small" disabled={!script.trim()} onClick={findLines} data-testid="voice-find-lines">
              {ed.marks.length ? 'Find lines again' : 'Show lines on the wave'}
            </button>
            {stale && <span className="small warn">Your lines changed. Tap "Find lines again".</span>}
          </div>
          <VoiceEditor
            v={ed}
            steps={markStep}
            onEdit={edit}
            canUndo={undo.length > 0}
            onUndo={() => {
              if (!undo.length) return;
              setEd(undo[undo.length - 1]);
              setUndo(undo.slice(0, -1));
            }}
          />
        </>
      )}
      <div className="row wrap">
        <button type="button" className="btn primary small" disabled={!ed || !script.trim() || busy} onClick={put} data-testid="voice-file-use">
          {busy ? 'Cutting the voice…' : 'Put voice on steps'}
        </button>
        {pieces > 0 && (
          <button type="button" className="btn small" onClick={story.clearVoiceFile} data-testid="voice-file-clear">
            Remove voice file pieces
          </button>
        )}
      </div>
      <p className="muted small">Your music in the Sound panel keeps playing and goes quieter while the voice talks.</p>
    </details>
  );
}

/** Changes the volume once, when you let go (one undo step). */
function VolumeSlider({ value }: { value: number }) {
  const [v, setV] = useState(value);
  useEffect(() => setV(value), [value]);
  return <Slider label="Story volume" value={v} min={0} max={200} step={5} suffix="%" onChange={setV} onCommit={() => v !== value && story.setStoryVolume(v / 100)} />;
}

/** The button that makes the voices, how far it is, and what went wrong. It keeps working when the dialog is closed. */
export function MakeVoices({ need, info, testid, children }: { need: number; info: VoiceInfo | undefined; testid: string; children?: ReactNode }) {
  const making = useUi((u) => u.voices);
  const error = useUi((u) => u.voiceError);
  const [have, setHave] = useState<boolean | null>(null);
  const id = info?.id ?? '';
  const busy = !!making;
  useEffect(() => {
    let live = true;
    setHave(null);
    void voiceDownloaded(id).then((h) => live && setHave(h));
    return () => {
      live = false;
    };
  }, [id, busy]);
  return (
    <>
      <div className="row wrap">
        {children}
        <button type="button" className="btn primary" onClick={() => void story.makeVoices()} disabled={busy || !need} data-testid={testid}>
          <Icon name="mic" size={13} /> {busy ? `Making voices (${making.done} of ${making.total} ready)` : need ? `Make voices (${need})` : 'All voices made'}
        </button>
      </div>
      {making ? (
        <>
          <div className="progress" role="progressbar" aria-valuenow={Math.round(making.frac * 100)} aria-valuemin={0} aria-valuemax={100} data-testid="story-progress">
            <div className="progress-bar" style={{ width: `${Math.round(making.frac * 100)}%` }} />
            <span>{making.msg}</span>
          </div>
          <p className="note">One line can take up to a minute. You can close this box and work on; just keep this tab open.</p>
        </>
      ) : (
        need > 0 && (
          <>
            {error && (
              <p className="error ai-error" role="alert" data-testid="voice-error">
                {error}
              </p>
            )}
            <p className="note">
              {need === 1 ? '1 line is' : `${need} lines are`} still silent: click <b>Make voices</b>.
              {have === false && info?.engine !== 'pc' && <> The first time, the voice is downloaded once (about {info?.mb ?? 60} MB, free). After that it works without internet.</>}
              {info?.engine === 'supertonic' && <> This voice can laugh, breathe and sigh: write <b>[laughs]</b>, <b>[breath]</b> or <b>[sighs]</b> in a line.</>}
            </p>
          </>
        )
      )}
    </>
  );
}

export function StoryDialog() {
  const doc = useDocument((d) => d.doc);
  const s = storyOf(doc);
  const steps = storySteps(doc);
  const listen = useListen();
  const [rec, setRec] = useState<{ id: Id; r: VoiceRecorder } | null>(null);
  useEffect(() => () => rec?.r.cancel(), [rec]);
  // Teaching style: the first time the story opens with steps but no lines, put ready-made lines on them.
  const empty = s.on && steps.length > 0 && !Object.keys(s.lines).length;
  useEffect(() => {
    if (empty) story.fillStoryLines();
  }, [empty]);
  const need = story.linesNeedingVoice(doc).length;
  const lines = steps.filter((st) => s.lines[st.id]?.text.trim() || s.lines[st.id]?.audio).length;
  const info = voiceInfo(s.voice);
  return (
    <Dialog
      title="Story voice"
      wide
      footer={
        <>
          <button
            type="button"
            className="btn"
            onClick={() => {
              closeDialog();
              seek(0);
              play();
            }}
          >
            Close and play
          </button>
          <button type="button" className="btn primary" onClick={closeDialog}>
            Done
          </button>
        </>
      }
    >
      {steps.length === 0 ? (
        <p className="note">First give your picture a draw &amp; colour animation (Steps tool or Trace). Then each step can have a story line here.</p>
      ) : (
        <>
          <p className="note">1. Fill fun lines (or write your own). 2. Make voices. 3. Press Play. Each step waits until its voice is done. The voice goes into the exported video too.</p>
          <div className="row wrap">
            <label className="check">
              <input type="checkbox" checked={s.on} onChange={(e) => story.setStoryOn(e.target.checked)} data-testid="story-on" /> Story voice on
            </label>
            <Select
              label="Language"
              value={s.lang}
              options={[
                { value: 'en', label: 'English' },
                { value: 'hi', label: 'हिन्दी (Hindi)' },
              ]}
              onChange={(v) => story.setStoryLang(v)}
            />
            <Select label="Voice" value={s.voice} options={voiceChoices(s.lang, s.voice)} onChange={(v) => story.setStoryVoice(v)} />
          </div>
          {info?.engine === 'pc' && <PcVoicePanel s={s} listen={listen} />}
          <MakeVoices need={need} info={info} testid="story-make">
            <button type="button" className="btn" onClick={story.fillStoryLines} data-testid="story-fill">
              <Icon name="plus" size={13} /> Fill fun lines
            </button>
          </MakeVoices>
          <p className="muted small">{lines} of {steps.length} steps have a line</p>
          <VoiceFilePanel steps={shapeSteps(steps)} s={s} listen={listen} />
          <VolumeSlider value={Math.round(s.volume * 100)} />
          <div className="story-list">
            {numbered(steps).map(({ st, n }) => (
              <StepRow key={st.id} n={n} step={st} line={s.lines[st.id]} s={s} listen={listen} rec={rec} setRec={setRec} />
            ))}
          </div>
          <p className="muted small">Tip: you can record your own voice for any step with the mic button. It is used instead of the made voice.</p>
        </>
      )}
    </Dialog>
  );
}
