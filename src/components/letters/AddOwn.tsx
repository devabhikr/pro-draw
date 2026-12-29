/** "Add your own": an idea → a prompt for any AI chat → its answer → a new picture in the video. */
import { useEffect, useMemo, useState } from 'react';
import { ownFixes, ownPrompt } from '@/engine/letters/ownPrompt';
import { isNumber, readOwnPicture, type Idea, type OwnKind } from '@/engine/letters/own';
import type { LetterPicture } from '@/engine/letters/types';
import { addPicture, newItem } from '@/engine/letters/video';
import { letterLines } from '@/services/letters/lettersGlyph';
import { lettersStore } from '@/stores/lettersStore';
import { toast } from '@/stores/uiStore';
import { IconButton, Select } from '../common/Fields';
import { FinishedPicture } from './FinishedPicture';

/** Phones may reload the page while you are in the AI chat, so the idea is kept. */
const KEEP = 'prodraw.letters.idea';
const START: Idea = { kind: 'stay', letter: '3', word: 'साँप', lang: 'hi' };
function lastIdea(): Idea {
  try {
    return { ...START, ...JSON.parse(localStorage.getItem(KEEP) ?? '{}') };
  } catch {
    return START;
  }
}

async function copy(text: string, done?: string) {
  try {
    await navigator.clipboard.writeText(text);
    if (done) toast(done, 'success');
    return true;
  } catch {
    toast('Could not copy. Open "See the prompt" and copy it by hand.', 'warning');
    return false;
  }
}

export function AddOwn({ own, onClose }: { own: LetterPicture[]; onClose: (added: boolean) => void }) {
  // In "Things to draw" a new thing is drawn step by step too.
  const [idea, setIdea] = useState((): Idea => (lettersStore.getState().video.set === 'things' ? { ...lastIdea(), kind: 'steps' } : lastIdea()));
  const [glyph, setGlyph] = useState<string[] | null>(null);
  const [answer, setAnswer] = useState('');
  const [copied, setCopied] = useState(false);
  const shapes = idea.kind === 'shapes';
  const steps = idea.kind === 'steps';
  /** Shapes and steps have no letter. */
  const alone = shapes || steps;
  const letter = alone ? '' : idea.letter.trim();

  const set = (part: Partial<Idea>) => {
    const next = { ...idea, ...part };
    setIdea(next);
    setCopied(false);
    try {
      localStorage.setItem(KEEP, JSON.stringify(next));
    } catch {
      /* only a help for the next time */
    }
  };

  /** Numbers look best inside the picture, letters when they bend: it changes with what you type. */
  const typeLetter = (text: string) => {
    const number = isNumber(text.trim());
    set({ letter: text, ...(text.trim() && number !== isNumber(idea.letter.trim()) ? { kind: number ? 'stay' : 'bend' } : {}) });
  };

  useEffect(() => {
    let live = true;
    setGlyph(null);
    void letterLines(letter).then((lines) => live && setGlyph(lines));
    return () => {
      live = false;
    };
  }, [letter]);

  const full = useMemo(() => ({ ...idea, letter }), [idea, letter]);
  const cannotWrite = !alone && !!letter && glyph?.length === 0;
  const ready = !!idea.word.trim() && (alone || !!glyph?.length);
  const prompt = ready ? ownPrompt(full, glyph ?? []) : '';

  const result = useMemo((): { picture?: LetterPicture; error?: string } => {
    if (!answer.trim() || !ready) return {};
    try {
      const picture = readOwnPicture(answer, full, glyph ?? []);
      addPicture(picture);
      return { picture };
    } catch (e) {
      return { error: (e as Error).message };
    }
  }, [answer, full, glyph, ready]);
  const shown = useMemo(() => result.picture && newItem(result.picture.id), [result.picture]);

  const paste = async () => {
    try {
      const t = await navigator.clipboard.readText();
      if (t) setAnswer(t);
    } catch {
      toast('Could not read the clipboard. Long-press the box and choose Paste.', 'warning');
    }
  };

  return (
    <div className="lv-over" onClick={(e) => e.target === e.currentTarget && onClose(false)}>
      <div className="lv-own" role="dialog" aria-label="Add your own" data-testid="letters-own-box">
        <header>
          <b>Add your own</b>
          <IconButton icon="close" title="Close this box" onClick={() => onClose(false)} />
        </header>
        <h4>1. Your idea</h4>
        <div className="lv-tabs">
          <button type="button" className={alone ? '' : 'active'} aria-pressed={!alone} onClick={() => alone && set({ kind: isNumber(idea.letter.trim()) ? 'stay' : 'bend' })}>
            Number or letter
          </button>
          <button type="button" className={shapes ? 'active' : ''} aria-pressed={shapes} onClick={() => set({ kind: 'shapes' })}>
            ● ▲ ■ Shapes
          </button>
          <button type="button" className={steps ? 'active' : ''} aria-pressed={steps} onClick={() => set({ kind: 'steps' })}>
            Step by step
          </button>
        </div>
        <div className="lv-idea">
          {alone ? <span>{steps ? 'Teach to draw' : 'The three shapes become'}</span> : <input type="text" aria-label="Number or letter" data-testid="own-letter" className="lv-idea-letter" maxLength={3} value={idea.letter} onChange={(e) => typeLetter(e.target.value)} />}
          {!alone && <span>becomes</span>}
          <input type="text" aria-label={steps ? 'What to draw' : 'What it becomes'} data-testid="own-word" maxLength={40} placeholder="साँप, snake, rocket…" value={idea.word} onChange={(e) => set({ word: e.target.value })} />
        </div>
        {cannotWrite && <p className="note warn">The app cannot write this letter. Try another one.</p>}
        {!alone && (
          <Select<OwnKind>
            label="How"
            value={idea.kind}
            options={[
              { value: 'stay', label: `${letter || 'It'} stays inside (best for numbers)` },
              { value: 'bend', label: `Its lines bend (best for letters)` },
            ]}
            onChange={(kind) => set({ kind })}
          />
        )}
        <Select
          label="Talks in"
          value={idea.lang}
          options={[
            { value: 'hi', label: 'Hindi' },
            { value: 'en', label: 'English' },
          ]}
          onChange={(lang) => set({ lang })}
        />
        <h4>2. Ask any AI chat</h4>
        <div className="lv-line-tools">
          <button type="button" className={`btn ${copied ? '' : 'primary'}`} data-testid="own-copy" disabled={!ready} onClick={() => void copy(prompt).then(setCopied)}>
            {copied ? 'Copied ✓ Copy again' : 'Copy prompt'}
          </button>
          <span className="small muted">Paste it in Gemini, ChatGPT or Claude. Then copy the answer.</span>
        </div>
        <details>
          <summary>See the prompt</summary>
          <textarea readOnly rows={6} data-testid="own-prompt" value={prompt} onFocus={(e) => e.currentTarget.select()} />
        </details>
        <h4>3. Paste the answer</h4>
        <textarea rows={3} data-testid="own-answer" aria-label="The AI's answer" value={answer} placeholder="The AI's whole answer goes here" onChange={(e) => setAnswer(e.target.value)} />
        <div className="lv-line-tools">
          <button type="button" className="btn small" onClick={() => void paste()}>
            Paste
          </button>
          <button type="button" className="btn small" disabled={!answer} onClick={() => setAnswer('')}>
            Clear
          </button>
        </div>
        {result.error && <p className="error">{result.error}</p>}
        {shown && result.picture && (
          <div className="lv-own-result" data-testid="own-result">
            <FinishedPicture item={shown} width={200} />
            <div>
              <b>{[result.picture.letter, result.picture.word].filter(Boolean).join(' · ')}</b>
              <button type="button" className="btn primary" data-testid="own-add" onClick={() => (lettersStore.getState().addOwn(result.picture!), onClose(true))}>
                Add to my video
              </button>
              <span className="small muted">You can change its colours, words and voice after that.</span>
            </div>
          </div>
        )}
        {(shown || result.error) && (
          <details>
            <summary>Not right? Tell the AI…</summary>
            {ownFixes(full).map((f) => (
              <button key={f} type="button" className="ai-fix" title="Copy" onClick={() => void copy(f, 'Copied. Paste it into the same AI chat.')}>
                {f}
              </button>
            ))}
          </details>
        )}
        {own.length > 0 && (
          <details>
            <summary>My pictures ({own.length})</summary>
            {own.map((p) => (
              <div key={p.id} className="lv-line-head">
                <span>{[p.letter, p.word].filter(Boolean).join(' · ')}</span>
                <IconButton icon="trash" size={12} title={`Take ${p.word} off my list`} onClick={() => lettersStore.getState().removeOwn(p.id)} />
              </div>
            ))}
          </details>
        )}
      </div>
    </div>
  );
}
