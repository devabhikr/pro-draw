/** Letter videos: numbers, letters and shapes that become pictures. Pick, change, play and export. */
import { useEffect, useMemo, useRef, useState } from 'react';
import { useStore } from 'zustand';
import { PAGE_H, PAGE_W } from '@/engine/letters/art';
import { finishedAt, planFilm } from '@/engine/letters/film';
import type { LetterPicture, VideoItem } from '@/engine/letters/types';
import { moveItem, newItem, newVideo, parseVideo, pictureOf, SETS, silentLines, videoJson, voiceFor } from '@/engine/letters/video';
import { pause as pauseEditor } from '@/engine/animation/playback';
import { downloadBlob, safeFileName } from '@/services/exportService';
import { makeVoices, type MakeProgress } from '@/services/letters/lettersVoices';
import { voiceDownloaded, voiceInfo } from '@/services/story/piper';
import { lettersStore } from '@/stores/lettersStore';
import { toast, uiStore } from '@/stores/uiStore';
import { IconButton } from '../common/Fields';
import { Icon } from '../common/Icon';
import { useListen } from '../dialogs/StoryDialog';
import { AddOwn } from './AddOwn';
import { ExportTab } from './ExportTab';
import { FinishedPicture } from './FinishedPicture';
import type { Recording } from './LineEditor';
import { PictureTab } from './PictureTab';
import { usePlayer } from './usePlayer';
import { VideoTab } from './VideoTab';
import './letters.css';

const clock = (t: number) => `${Math.floor(t / 60)}:${String(Math.floor(t % 60)).padStart(2, '0')}`;
/** YouTube Shorts can be this long. */
const SHORTS = 180;

const nameOf = (item: { picture: string; word: string }) => [pictureOf(item.picture).letter, item.word].filter(Boolean).join(' · ');

const HELP = [
  ['Pick', 'Choose 1 to 10, अ to अः, Shapes or Things to draw on top. Untick a picture to leave it out. Use the arrows to change the order.'],
  ['Change a picture', 'Tap it in the list. Change its word and what it says. Tap a part of the picture to change its colour.'],
  ['Teach drawing', 'Open "Things to draw". Tick one thing for one short video, or more for a longer one. Every step has its own words.'],
  ['Add your own idea', 'Tap "Add your own". Type the idea, copy the prompt into any AI chat, paste its answer back, and the new picture is in your list.'],
  ['New words need a voice', 'Tap "Make voices", or tap the mic and record your own.'],
  ['One voice file for all', 'Open "Whole video", then "My own voice file". Copy all lines, make one sound file with a short pause after each line, and pick it. The app puts every line in its place.'],
  ['Change the whole video', 'Open "Whole video" for speed, music, dance, glow, first page and last page.'],
  ['See it', 'Press play. "Play this one" shows only the picture you are changing.'],
  ['Get the video', 'Open "Export" and tap "Make the video".'],
];

type Tab = 'picture' | 'video' | 'export';

/** The list on the left: which pictures, in which order. */
function PictureList({ items, own, selected, onPick, onNew, onAdded }: { own: LetterPicture[]; onNew: () => void; onAdded: () => void; items: VideoItem[]; selected: string | null; onPick: (key: string) => void }) {
  const { change, select } = lettersStore.getState();
  return (
    <aside className="lv-list">
      {items.map((item, n) => (
        <div key={item.key} className={`lv-item ${item.key === selected ? 'active' : ''} ${item.on ? '' : 'off'}`} data-testid="letters-item">
          <input type="checkbox" checked={item.on} aria-label={`Use ${nameOf(item)}`} title="In the video or not" onChange={(e) => change('on', (v) => ({ ...v, items: v.items.map((i) => (i.key === item.key ? { ...i, on: e.target.checked } : i)) }))} />
          <button type="button" className="lv-item-main" onClick={() => onPick(item.key)}>
            <FinishedPicture item={item} width={52} />
            <span>{nameOf(item)}</span>
          </button>
          <span className="lv-item-tools">
            <IconButton icon="up" size={12} title="Earlier" disabled={n === 0} onClick={() => change('move', (v) => moveItem(v, item.key, -1))} />
            <IconButton icon="down" size={12} title="Later" disabled={n === items.length - 1} onClick={() => change('move', (v) => moveItem(v, item.key, 1))} />
            <IconButton icon="trash" size={12} title="Remove from the list" onClick={() => change(`remove ${item.key}`, (v) => ({ ...v, items: v.items.filter((i) => i.key !== item.key) }))} />
          </span>
        </div>
      ))}
      <button type="button" className="btn primary lv-new" data-testid="letters-own" onClick={onNew}>
        <Icon name="wand" size={14} /> Add your own
      </button>
      <select
        className="lv-add"
        value=""
        aria-label="Add a picture"
        data-testid="letters-add"
        onChange={(e) => {
          const item = newItem(e.target.value);
          change(`add ${item.key}`, (v) => ({ ...v, items: [...v.items, item] }));
          select(item.key);
          onAdded();
        }}
      >
        <option value="">+ Add a picture…</option>
        {own.length > 0 && (
          <optgroup label="My pictures">
            {own.map((p) => (
              <option key={p.id} value={p.id}>
                {[p.letter, p.word].filter(Boolean).join(' · ')}
              </option>
            ))}
          </optgroup>
        )}
        {SETS.map((s) => (
          <optgroup key={s.id} label={s.name}>
            {s.pictures.map((p) => (
              <option key={p.id} value={p.id}>
                {nameOf({ picture: p.id, word: p.word })}
              </option>
            ))}
          </optgroup>
        ))}
      </select>
    </aside>
  );
}

export function LettersStudio() {
  const { video, past, selected, loading, own } = useStore(lettersStore);
  const { open, select, undo, replace, keepClip } = lettersStore.getState();
  const film = useMemo(() => planFilm(video), [video]);
  const player = usePlayer(film);
  const { pause, play, seek } = player;
  const [tab, setTab] = useState<Tab>('picture');
  const [help, setHelp] = useState(false);
  const [adding, setAdding] = useState(false);
  const [recording, setRecording] = useState<Recording | null>(null);
  const [making, setMaking] = useState<MakeProgress | null>(null);
  const maker = useRef<AbortController | null>(null);
  const file = useRef<HTMLInputElement>(null);
  const listen = useListen();
  const item = video.items.find((i) => i.key === selected) ?? video.items[0] ?? null;
  const missing = useMemo(() => silentLines(video), [video]);
  const spot = item && finishedAt(film, item.key);

  useEffect(() => {
    pauseEditor();
    // The set that was open last time in this visit, with its saved changes.
    void open(lettersStore.getState().video.set);
    return () => maker.current?.abort();
  }, [open]);
  const recorder = useRef<Recording | null>(null);
  recorder.current = recording;
  useEffect(() => () => recorder.current?.recorder.cancel(), []);

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      const typing = (e.target as HTMLElement).closest?.('input, textarea, select, button');
      if (e.key === ' ' && !typing) {
        e.preventDefault();
        if (player.playing) pause();
        else void play();
      } else if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'z' && !typing) {
        e.preventDefault();
        undo();
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [player.playing, pause, play, undo]);

  const pick = (key: string) => {
    select(key);
    setTab('picture');
    const at = finishedAt(film, key);
    if (at) seek(at.done);
  };
  /** A new picture is shown at once, also in the list. */
  const added = useRef(false);
  const showAdded = () => {
    added.current = true;
    setTab('picture');
  };
  useEffect(() => {
    if (!added.current || !spot) return;
    added.current = false;
    seek(spot.done);
    document.querySelector('.lv-item.active')?.scrollIntoView({ block: 'nearest', inline: 'nearest' });
  });
  const make = async () => {
    pause();
    const stop = (maker.current = new AbortController());
    try {
      const voices = [...new Set(missing.map((r) => voiceFor(video, r).voice))];
      for (const v of voices) if (!(await voiceDownloaded(v))) toast(`The voice is downloaded once (about ${voiceInfo(v)?.mb} MB). After that it works offline.`);
      await makeVoices(video, keepClip, setMaking, stop.signal);
    } catch (e) {
      toast((e as Error).message, 'error');
    } finally {
      setMaking(null);
    }
  };
  const openFile = async (f: File) => {
    try {
      replace(parseVideo(await f.text()));
      toast(`Opened "${f.name}"`, 'success');
    } catch (e) {
      toast((e as Error).message, 'error');
    }
  };
  const tools = { listen, recording, setRecording, pause };

  return (
    <div className="lv" role="dialog" aria-label="Letter videos" data-testid="letters-studio">
      <header className="lv-head">
        <b className="lv-title">Letter videos</b>
        <div className="lv-tabs" role="tablist" aria-label="Set">
          {SETS.map((s) => (
            <button key={s.id} type="button" role="tab" aria-selected={video.set === s.id} className={video.set === s.id ? 'active' : ''} disabled={loading || !!making} onClick={() => video.set !== s.id && (seek(0), void open(s.id))}>
              {s.name}
            </button>
          ))}
        </div>
        <div className="tb-spacer" />
        <IconButton icon="undo" title="Undo" disabled={!past.length} onClick={undo} />
        <button type="button" className="btn small" title="All pictures, words and settings as they were at first (Undo brings your changes back)" onClick={() => replace(newVideo(video.set))}>
          Start again
        </button>
        <IconButton icon="save" title="Save file (to keep it or use it on another device)" onClick={() => downloadBlob(new Blob([videoJson(video)], { type: 'application/json' }), `${safeFileName(SETS.find((s) => s.id === video.set)!.name)}.letters.json`)} />
        <IconButton icon="open" title="Open a saved file" onClick={() => file.current?.click()} />
        <button type="button" className={`btn small ${help ? 'primary' : ''}`} aria-expanded={help} data-testid="letters-help" onClick={() => setHelp(!help)}>
          How to use
        </button>
        <IconButton icon="close" title="Close (your changes stay saved)" onClick={() => uiStore.getState().openDialog(null)} />
        <input
          ref={file}
          type="file"
          accept=".json,application/json"
          hidden
          onChange={(e) => {
            const f = e.target.files?.[0];
            e.target.value = '';
            if (f) void openFile(f);
          }}
        />
      </header>
      {help && (
        <ol className="lv-help">
          {HELP.map(([what, how]) => (
            <li key={what}>
              <b>{what}.</b> {how}
            </li>
          ))}
        </ol>
      )}
      <PictureList own={own} onAdded={showAdded} onNew={() => (pause(), setAdding(true))} items={video.items} selected={item?.key ?? null} onPick={pick} />
      {adding && (
        <AddOwn
          own={own}
          onClose={(added) => {
            setAdding(false);
            if (added) showAdded();
          }}
        />
      )}
      <main className="lv-stage">
        <canvas ref={player.canvas} width={PAGE_W * 0.6} height={PAGE_H * 0.6} data-testid="letters-canvas" onClick={() => (player.playing ? pause() : void play())} />
        <div className="lv-play">
          <IconButton icon={player.playing ? 'pause' : 'play'} title={player.playing ? 'Pause (Space)' : 'Play (Space)'} onClick={() => (player.playing ? pause() : void play())} />
          <input type="range" min={0} max={film.total} step={0.05} value={player.time} aria-label="Time" onChange={(e) => seek(Number(e.target.value))} />
          <span className="lv-time">
            {clock(player.time)} / <span data-testid="letters-length">{clock(film.total)}</span>
          </span>
        </div>
        <div className="lv-play">
          <button type="button" className="btn small" disabled={!spot} data-testid="letters-play-one" onClick={() => spot && void play(spot.from, spot.to)}>
            <Icon name="play" size={12} /> Play this one
          </button>
          <button type="button" className="btn small" onClick={() => void play(0)}>
            From the start
          </button>
          <span className={`small ${film.total <= SHORTS ? 'lv-ok' : 'lv-need'}`}>{film.total <= SHORTS ? 'Fits YouTube Shorts' : 'Over 3 minutes: too long for Shorts'}</span>
        </div>
        {(missing.length > 0 || making) && (
          <div className="lv-voices" data-testid="letters-voices">
            {making ? (
              <>
                <span>
                  Making voice {making.done + 1} of {making.total}
                  {making.download !== null && ` (getting the voice: ${Math.round(making.download * 100)}%)`}
                </span>
                <button type="button" className="btn small" onClick={() => (maker.current?.abort(), setMaking(null))}>
                  Stop
                </button>
              </>
            ) : (
              <>
                <span>{missing.length === 1 ? '1 line needs a voice' : `${missing.length} lines need a voice`}</span>
                <button type="button" className="btn small primary" onClick={() => void make()}>
                  Make voices
                </button>
              </>
            )}
          </div>
        )}
      </main>
      <aside className="lv-side">
        <div className="lv-tabs" role="tablist" aria-label="Settings">
          {(
            [
              ['picture', 'This picture'],
              ['video', 'Whole video'],
              ['export', 'Export'],
            ] as [Tab, string][]
          ).map(([id, label]) => (
            <button key={id} type="button" role="tab" aria-selected={tab === id} className={tab === id ? 'active' : ''} onClick={() => setTab(id)}>
              {label}
            </button>
          ))}
        </div>
        <div className="lv-panel">
          {tab === 'picture' && (item ? <PictureTab video={video} item={item} tools={tools} /> : <p className="note">The list is empty. Add a picture.</p>)}
          {tab === 'video' && <VideoTab key={video.set} video={video} film={film} tools={tools} />}
          {/* Stays, so looking at another tab does not stop the export. */}
          <div hidden={tab !== 'export'} className="lv-panel-in">
            <ExportTab video={video} missing={missing.length} pause={pause} />
          </div>
        </div>
      </aside>
    </div>
  );
}
