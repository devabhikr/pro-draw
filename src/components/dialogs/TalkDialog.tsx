/**
 * Talking picture: the picture gets eyes and a mouth and talks while it is made.
 * 1. Pick its nature and language, copy the prompt and save the numbered picture.
 * 2. Paste the AI's answer. 3. Change lines and feelings, make the voices, play.
 */
import { useEffect, useMemo, useState } from 'react';
import type { Feeling, Id, StorySettings } from '@/types/document';
import { useDocument } from '@/stores/hooks';
import { toast } from '@/stores/uiStore';
import { storyOf, storySteps } from '@/engine/story/story';
import { FEELINGS, NATURES, readTalkAnswer, talkPrompt } from '@/engine/story/talkPrompt';
import { downloadBlob, safeFileName } from '@/services/exportService';
import type { VoiceRecorder } from '@/services/audio/audioSources';
import { voiceDownloaded, voiceInfo, voicesFor } from '@/services/story/piper';
import { play, seek } from '@/engine/animation/playback';
import * as story from '@/app/storyCommands';
import * as talk from '@/app/talkCommands';
import { Select } from '../common/Fields';
import { Icon } from '../common/Icon';
import { closeDialog, Dialog } from './Dialogs';
import { StepRow, useListen } from './StoryDialog';

/** What you typed stays while the app is open (you go to the AI chat and come back). */
const kept = { answer: '' };

export function TalkDialog() {
  const doc = useDocument((d) => d.doc);
  const s = storyOf(doc);
  const t = talk.talkOf(doc);
  const steps = useMemo(() => storySteps(doc), [doc]);
  const [what, setWhat] = useState(t.what);
  const [nature, setNature] = useState(t.nature);
  const [lang, setLang] = useState<StorySettings['lang']>(doc.story ? s.lang : 'hi');
  const [prompt, setPrompt] = useState('');
  const [picture, setPicture] = useState<{ url: string; blob: Blob } | null>(null);
  const [answer, setAnswerRaw] = useState(kept.answer);
  const [error, setError] = useState<string | null>(null);
  const [order, setOrder] = useState(true);
  const [hideOwn, setHideOwn] = useState(true);
  const [rec, setRec] = useState<{ id: Id; r: VoiceRecorder } | null>(null);
  const [making, setMaking] = useState<{ msg: string; frac: number } | null>(null);
  const [have, setHave] = useState<boolean | null>(null);
  const listen = useListen();
  useEffect(() => () => rec?.r.cancel(), [rec]);
  useEffect(() => () => (picture ? URL.revokeObjectURL(picture.url) : undefined), [picture]);
  useEffect(() => {
    let live = true;
    void voiceDownloaded(s.voice).then((h) => live && setHave(h));
    return () => {
      live = false;
    };
  }, [s.voice, making]);
  const setAnswer = (x: string) => {
    setAnswerRaw((kept.answer = x));
    setError(null);
  };

  /** Numbers the steps again (only when something changed), so the prompt, the picture and the answer fit together. */
  const prepare = async () => {
    if (prompt && picture) return { text: prompt, blob: picture.blob };
    const settings = talk.prepareTalk({ what, nature }, lang);
    const text = talkPrompt(doc, settings, lang);
    const blob = await talk.talkPicture();
    setPrompt(text);
    setPicture({ url: URL.createObjectURL(blob), blob });
    return { text, blob };
  };
  const changed = () => {
    setPrompt('');
    setPicture(null);
  };
  const copyPrompt = async () => {
    try {
      const { text } = await prepare();
      await navigator.clipboard.writeText(text);
      toast('Prompt copied. Now save the picture, and give both to the AI chat.', 'success');
    } catch {
      toast('Could not copy. Open "See the prompt" and copy it by hand.', 'warning');
    }
  };
  const savePicture = async () => {
    try {
      const { blob } = await prepare();
      downloadBlob(blob, `${safeFileName(what || doc.name)}-numbers.png`);
    } catch (e) {
      toast((e as Error).message, 'error');
    }
  };
  const paste = async () => {
    try {
      const text = await navigator.clipboard.readText();
      if (text) setAnswer(text);
    } catch {
      toast('Could not read the clipboard. Long-press the box and choose Paste.', 'warning');
    }
  };
  const use = () => {
    try {
      const settings = t.steps.length ? t : talk.prepareTalk({ what, nature }, lang);
      const a = readTalkAnswer(answer, settings.steps.length);
      const { lines } = talk.applyTalkAnswer(a, { order, hideOwn });
      const missing = [!a.eyes && 'eyes', !a.mouth && 'mouth'].filter(Boolean).join(' and ');
      toast(`Your picture has ${lines} talking lines now.${missing ? ` The AI gave no place for the ${missing}, so the app chose one.` : ''}`, 'success');
      setAnswer('');
      // The steps have a new order now: the next prompt numbers them again.
      changed();
    } catch (e) {
      setError((e as Error).message);
    }
  };
  const need = story.linesNeedingVoice(doc).length;
  const make = async () => {
    setMaking({ msg: 'Starting…', frac: 0 });
    try {
      const n = await story.makeVoices((msg, frac) => setMaking({ msg, frac }));
      if (n) toast(`Made ${n} voice lines. Press Play.`, 'success');
    } catch (e) {
      toast((e as Error).message, 'error');
    } finally {
      setMaking(null);
    }
  };
  const said = steps.map((st, i) => ({ st, n: i + 1 })).filter(({ st }) => s.lines[st.id]);
  const info = voiceInfo(s.voice);

  return (
    <Dialog
      title="Talking picture"
      wide
      footer={
        <>
          {t.on && (
            <button
              type="button"
              className="btn"
              data-testid="talk-play"
              onClick={() => {
                closeDialog();
                seek(0);
                play();
              }}
            >
              Close and play
            </button>
          )}
          <button type="button" className="btn primary" onClick={closeDialog}>
            Done
          </button>
        </>
      }
    >
      {steps.length === 0 ? (
        <p className="note">First trace a picture (or draw one with the Steps tool). Then it can talk.</p>
      ) : (
        <>
          <details className="new-more" open={!t.on} data-testid="talk-story">
            <summary>{t.on ? 'Get a new story' : 'Get the story'}</summary>
            <p className="ai-step">
              <b>1.</b> Who is talking?
            </p>
            <div className="row wrap">
              <label className="field">
                <span className="field-label">Picture</span>
                <input value={what} data-testid="talk-what" placeholder="car" maxLength={60} onChange={(e) => (setWhat(e.target.value), changed())} />
              </label>
              <Select label="Nature" value={nature} options={NATURES.map((n) => ({ value: n.value, label: n.label }))} onChange={(v) => (setNature(v), changed())} />
              <Select
                label="Language"
                value={lang}
                options={[
                  { value: 'hi', label: 'हिन्दी (Hindi)' },
                  { value: 'en', label: 'English' },
                ]}
                onChange={(v) => (setLang(v), changed())}
              />
            </div>
            <p className="ai-step">
              <b>2.</b> Give these two to any AI chat (Gemini, ChatGPT, Claude)
            </p>
            <div className="row wrap">
              <button type="button" className="btn primary" data-testid="talk-copy" onClick={() => void copyPrompt()}>
                Copy prompt
              </button>
              <button type="button" className="btn primary" data-testid="talk-picture" onClick={() => void savePicture()}>
                Save numbered picture
              </button>
            </div>
            {picture && <img className="talk-picture" src={picture.url} alt="Your picture with step numbers" />}
            {prompt && (
              <details className="new-more">
                <summary>See the prompt</summary>
                <textarea className="ai-text" readOnly rows={8} value={prompt} data-testid="talk-prompt" onFocus={(e) => e.currentTarget.select()} />
              </details>
            )}
            <p className="ai-step">
              <b>3.</b> Paste the AI&apos;s answer here
            </p>
            <textarea className="ai-text" rows={5} value={answer} data-testid="talk-answer" placeholder={'EYES: 38,40 and 58,40\nMOUTH: 48,55\n1 | body | scared | Where are my wheels?'} onChange={(e) => setAnswer(e.target.value)} />
            <div className="row wrap">
              <button type="button" className="btn small" onClick={() => void paste()}>
                Paste
              </button>
              <label className="check small">
                <input type="checkbox" checked={order} onChange={(e) => setOrder(e.target.checked)} /> Change the drawing order (the part with the face first)
              </label>
              <label className="check small">
                <input type="checkbox" checked={hideOwn} onChange={(e) => setHideOwn(e.target.checked)} /> Hide the picture&apos;s own eyes and mouth
              </label>
            </div>
            {error && <p className="error ai-error">{error}</p>}
            <div className="new-dialog-actions">
              <button type="button" className="btn primary" disabled={!answer.trim()} data-testid="talk-use" onClick={use}>
                Make it talk
              </button>
            </div>
          </details>
          {t.on && (
            <>
              <p className="note">Read the lines once: the AI can make mistakes. An eye in the wrong place? Close this and drag it.</p>
              <div className="row wrap">
                <Select label="Voice" value={s.voice} options={voicesFor(s.lang).map((x) => ({ value: x.id, label: x.name }))} onChange={(v) => story.setStoryVoice(v)} />
                {info?.engine !== 'pc' && (
                  <label className="check small">
                    <input type="checkbox" checked={!!t.cute} data-testid="talk-cute" onChange={(e) => talk.setTalkCute(e.target.checked)} /> Cute (higher) voice
                  </label>
                )}
                <button type="button" className="btn primary" onClick={() => void make()} disabled={!!making || !need} data-testid="talk-make">
                  <Icon name="mic" size={13} /> {need ? `Make voices (${need})` : 'All voices made'}
                </button>
              </div>
              {making ? (
                <div className="progress" role="progressbar" aria-valuenow={Math.round(making.frac * 100)} aria-valuemin={0} aria-valuemax={100}>
                  <div className="progress-bar" style={{ width: `${Math.round(making.frac * 100)}%` }} />
                  <span>{making.msg}</span>
                </div>
              ) : (
                have === false && need > 0 && info?.engine !== 'pc' && <p className="note">The first time, the voice is downloaded once (about {info?.mb ?? 60} MB, free). Or record your own voice with the mic button: it has the most feeling.</p>
              )}
              <div className="story-list">
                {said.map(({ st, n }) => (
                  <StepRow
                    key={st.id}
                    n={n}
                    step={st.say ? { ...st, start: st.say.start } : st}
                    line={s.lines[st.id]}
                    s={s}
                    listen={listen}
                    rec={rec}
                    setRec={setRec}
                    extra={<Select title="How it feels: its face and its move" value={s.lines[st.id].feel ?? 'happy'} options={FEELINGS} onChange={(v: Feeling) => talk.setLineFeel(st.id, v)} />}
                  />
                ))}
              </div>
              <div className="row wrap">
                <button type="button" className="btn small" data-testid="talk-stop" onClick={talk.stopTalking}>
                  Stop talking (take the face away)
                </button>
              </div>
            </>
          )}
        </>
      )}
    </Dialog>
  );
}
