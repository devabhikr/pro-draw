/**
 * "My own voice file": one voice file for the whole video, cut by itself at the pauses.
 * The same panel is in Story and in Letter videos.
 */
import { useMemo, useRef, useState, type ReactNode } from 'react';
import { parsePlainLines, parseScript, type Place } from '@/engine/story/script';
import type { EditedVoice } from '@/engine/story/voiceEdit';
import { AUDIO_ACCEPT, loadSource } from '@/services/audio/audioSources';
import { findVoiceMarks, loadVoiceForEdit, markPlaces } from '@/services/story/voiceFile';
import { toast } from '@/stores/uiStore';
import { Icon } from '../common/Icon';
import type { useListen } from './StoryDialog';
import { VoiceEditor } from './VoiceEditor';

const sec = (t: number) => `${t.toFixed(1)} s`;

const readFile = (f: Blob) =>
  new Promise<string>((res, rej) => {
    const fr = new FileReader();
    fr.onload = () => res(String(fr.result));
    fr.onerror = () => rej(new Error('Could not read the file.'));
    fr.readAsDataURL(f);
  });

export interface KeptVoice {
  voice: { src: string; name: string; length: number } | null;
  /** The lines as you changed them. Null: not changed. */
  script: string | null;
  ed: EditedVoice | null;
  undo: EditedVoice[];
  missed: number;
}
export const newKeptVoice = (): KeptVoice => ({ voice: null, script: null, ed: null, undo: [], missed: 0 });

interface Props {
  /** The voice file and its edits, kept by the caller while the app is open. */
  kept: KeptVoice;
  /** What the copy button copies. */
  list: string;
  /** The lines when they are known already (letter videos). */
  lines?: string;
  words: { one: string; many: string; copy: string; copied: string };
  help: ReactNode;
  /** Where the lines can go, in order. */
  places: Place[];
  /** How many places have a piece now. */
  pieces: number;
  on: boolean;
  onSwitch: (on: boolean) => void;
  onPut: (v: EditedVoice, missed: number) => Promise<{ placed: number; unused: number }>;
  onClear: () => void;
  listen: ReturnType<typeof useListen>;
  volume: number;
  note: string;
}

export function VoiceFilePanel({ kept, list, lines = '', words, help, places, pieces, on, onSwitch, onPut, onClear, listen, volume, note }: Props) {
  const [voice, setVoiceRaw] = useState(kept.voice);
  const [changed, setChangedRaw] = useState(kept.script);
  const script = changed ?? lines;
  const [ed, setEdRaw] = useState(kept.ed);
  const [undo, setUndoRaw] = useState(kept.undo);
  const [busy, setBusy] = useState(false);
  const [showList, setShowList] = useState(false);
  const liveRef = useRef<EditedVoice | null>(null);
  const setVoice = (x: typeof voice) => setVoiceRaw((kept.voice = x));
  const setScript = (x: string | null) => setChangedRaw((kept.script = x));
  const setEd = (x: EditedVoice | null) => setEdRaw((kept.ed = x));
  const setUndo = (x: EditedVoice[]) => setUndoRaw((kept.undo = x));
  const markStep = useMemo(() => (ed?.marks.length ? markPlaces(ed, places) : []), [ed, places]);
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
      toast(words.copied, 'success');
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
  const findLines = (v = ed) => {
    if (!v) return null;
    try {
      const { marks, missed } = findVoiceMarks(v, script);
      kept.missed = missed;
      const next = { ...v, marks };
      setUndo(v === ed ? [...undo.slice(-29), v] : []);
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
      const r = await onPut(v, kept.missed);
      toast(`Put your voice on ${r.placed} ${words.many}.${r.unused ? ` ${r.unused} lines had no ${words.one} and were left out.` : ''} Press Play.`, 'success');
    } catch (e) {
      toast((e as Error).message, 'error');
    } finally {
      setBusy(false);
    }
  };
  return (
    <details className="voice-file" data-testid="voice-file" open={kept.voice ? true : undefined}>
      <summary>My own voice file (auto timing){pieces ? (on ? ` · on ${pieces} ${words.many}` : ' · off') : ''}</summary>
      {pieces > 0 && (
        <label className="check">
          <input type="checkbox" checked={on} onChange={(e) => onSwitch(e.target.checked)} data-testid="voice-file-on" /> Use my voice file
        </label>
      )}
      <p className="note">{help}</p>
      <div className="row wrap">
        <button type="button" className="btn small" onClick={copy} data-testid="copy-steps">
          {words.copy}
        </button>
        <button type="button" className="btn small" onClick={() => setShowList(!showList)}>
          {showList ? 'Hide list' : 'Show list'}
        </button>
      </div>
      {showList && <textarea className="story-text" readOnly rows={Math.min(8, list.split('\n').length)} value={list} data-testid="step-list" onFocus={(e) => e.target.select()} />}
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
                const v = await loadVoiceForEdit(src);
                setVoice({ src, name: f.name, length: buf.duration });
                setUndo([]);
                setEd(v);
                // The lines are known already, so they are shown at once.
                if (lines) findLines(v);
              } catch (err) {
                toast((err as Error).message, 'error');
              }
            }}
          />
        </label>
        {voice && (
          <>
            <button type="button" className="icon-btn" onClick={() => listen.toggle('voice-file', voice.src, volume)} aria-label="Listen to the file as it came" title="Listen to the file as it came">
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
            <button type="button" className="btn small" disabled={!script.trim()} onClick={() => findLines()} data-testid="voice-find-lines">
              {ed.marks.length ? 'Find lines again' : 'Show lines on the wave'}
            </button>
            {lines && changed !== null && changed !== lines && (
              <button type="button" className="btn small" onClick={() => setScript(null)}>
                Lines as in the video
              </button>
            )}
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
          {busy ? 'Cutting the voice…' : `Put voice on ${words.many}`}
        </button>
        {pieces > 0 && (
          <button type="button" className="btn small" onClick={onClear} data-testid="voice-file-clear">
            Remove voice file pieces
          </button>
        )}
      </div>
      <p className="muted small">{note}</p>
    </details>
  );
}
