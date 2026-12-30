/**
 * Sound panel: add music, a recorded voice or sound effects, then set when
 * each one starts, how loud it is, where it is cut and how it fades.
 * Everything here is heard when you press Play and goes into the exported video.
 */
import { useEffect, useRef, useState } from 'react';
import type { AudioClip, AudioKind } from '@/types/document';
import { useAnimation, useDocument, useUi } from '@/stores/hooks';
import { animationStore } from '@/stores/animationStore';
import { documentStore } from '@/stores/documentStore';
import { toast } from '@/stores/uiStore';
import { audioSettings, clipEnd, liveClip } from '@/engine/audio/audioMix';
import { BUILTIN_SOUNDS } from '@/services/audio/builtinSounds';
import { SOUND_FILES, type SoundFile } from '@/services/audio/soundFiles';
import { AUDIO_ACCEPT, loadSource, VoiceRecorder } from '@/services/audio/audioSources';
import { previewSound, setPlaybackMuted } from '@/services/audio/audioPlayer';
import { pause, play, seek, togglePlay } from '@/engine/animation/playback';
import * as audio from '@/app/audioCommands';
import { NumberField, Slider } from '../common/Fields';
import { Icon } from '../common/Icon';
import { Dialog } from './Dialogs';

const KIND_LABEL: Record<AudioKind, string> = { music: 'Music', voice: 'Voice', effect: 'Effect' };
const sec = (t: number) => `${t.toFixed(1)} s`;

/** Plays one sound by itself; a second tap stops it. */
function usePreview() {
  const stopRef = useRef<(() => void) | null>(null);
  const [playing, setPlaying] = useState<string | null>(null);
  const stop = () => {
    stopRef.current?.();
    stopRef.current = null;
    setPlaying(null);
  };
  useEffect(() => stop, []);
  const toggle = async (key: string, src: string, offset = 0, volume = 1, seconds?: number) => {
    const was = playing;
    stop();
    if (was === key) return;
    try {
      const buf = await loadSource(src);
      const len = Math.min(seconds ?? buf.duration - offset, 12);
      stopRef.current = await previewSound(buf, offset, volume, len);
      setPlaying(key);
      const timer = setTimeout(() => setPlaying((p) => (p === key ? null : p)), len * 1000 + 100);
      const s = stopRef.current;
      stopRef.current = () => {
        clearTimeout(timer);
        s();
      };
    } catch (e) {
      toast((e as Error).message, 'error');
    }
  };
  return { playing, toggle, stop };
}

/** A slider that changes the clip once, when you let go (one undo step). */
function ClipSlider({ value, onCommit, ...rest }: { value: number; onCommit: (v: number) => void; min: number; max: number; step: number; label: string; suffix?: string }) {
  const [v, setV] = useState(value);
  useEffect(() => setV(value), [value]);
  return <Slider {...rest} value={v} onChange={setV} onCommit={() => v !== value && onCommit(v)} />;
}

function ClipEditor({ clip, preview }: { clip: AudioClip; preview: ReturnType<typeof usePreview> }) {
  const time = useAnimation((s) => s.time);
  const videoEnd = useDocument((s) => s.doc.timeline.duration);
  const up = (patch: Partial<AudioClip>, label?: string) => audio.updateClip(clip.id, patch, label);
  const maxTrim = Math.max(0, clip.length - 0.05);
  return (
    <div className="audio-editor" data-testid="audio-editor">
      <div className="row">
        <input className="audio-name" value={clip.name} aria-label="Sound name" onChange={(e) => up({ name: e.target.value }, 'Rename sound')} />
        <span className="muted small">
          {KIND_LABEL[clip.kind]} · file {sec(clip.length)}
        </span>
      </div>
      <div className="grid2">
        <NumberField label="Starts at" value={clip.start} min={0} max={3600} step={0.1} precision={2} suffix="s" onChange={(v) => up({ start: v }, 'Move sound')} />
        <NumberField label="Plays for" value={clip.duration} min={0.05} max={3600} step={0.1} precision={2} suffix="s" onChange={(v) => up({ duration: v }, 'Sound length')} />
      </div>
      <div className="row wrap">
        <button type="button" className="btn small" onClick={() => up({ start: time }, 'Move sound')} title="Start this sound where the playhead is">
          Start at playhead ({sec(time)})
        </button>
        <button type="button" className="btn small" onClick={() => audio.fillToEnd(clip.id)} title="Play until the video ends, repeating if needed">
          Play to video end
        </button>
      </div>
      <ClipSlider label="Cut from the beginning" value={clip.trimStart} min={0} max={Math.max(0.1, +maxTrim.toFixed(1))} step={0.1} suffix=" s" onCommit={(v) => up({ trimStart: v }, 'Cut sound')} />
      <ClipSlider label="Volume" value={Math.round(clip.volume * 100)} min={0} max={200} step={5} suffix="%" onCommit={(v) => up({ volume: v / 100 }, 'Sound volume')} />
      <div className="grid2">
        <ClipSlider label="Fade in" value={clip.fadeIn} min={0} max={5} step={0.1} suffix=" s" onCommit={(v) => up({ fadeIn: v }, 'Fade in')} />
        <ClipSlider label="Fade out" value={clip.fadeOut} min={0} max={5} step={0.1} suffix=" s" onCommit={(v) => up({ fadeOut: v }, 'Fade out')} />
      </div>
      <div className="row wrap">
        <label className="check small">
          <input type="checkbox" checked={clip.loop} onChange={(e) => up({ loop: e.target.checked }, e.target.checked ? 'Repeat sound' : 'Play sound once')} /> Repeat when it ends
        </label>
        <label className="check small">
          <input type="checkbox" checked={clip.muted} onChange={(e) => up({ muted: e.target.checked }, e.target.checked ? 'Mute sound' : 'Unmute sound')} /> Mute
        </label>
      </div>
      {clip.start >= videoEnd && <p className="note warn">This sound starts after the video ends ({sec(videoEnd)}), so it will not be heard.</p>}
      <div className="row wrap">
        <button type="button" className="btn small" onClick={() => preview.toggle(clip.id, clip.src, clip.trimStart, clip.volume, clip.duration)}>
          <Icon name={preview.playing === clip.id ? 'stop' : 'play'} size={12} /> {preview.playing === clip.id ? 'Stop' : 'Listen'}
        </button>
        <button
          type="button"
          className="btn small"
          onClick={() => {
            pause();
            seek(Math.max(0, clip.start - 1));
            play();
          }}
          title="Play the video from just before this sound"
        >
          <Icon name="play" size={12} /> Play video here
        </button>
        <div className="tb-spacer" />
        <button type="button" className="btn small danger" onClick={() => audio.removeClip(clip.id)}>
          <Icon name="trash" size={12} /> Delete
        </button>
      </div>
    </div>
  );
}

function Recorder() {
  const [rec, setRec] = useState<VoiceRecorder | null>(null);
  const [startAt, setStartAt] = useState(0);
  const [busy, setBusy] = useState(false);
  const [withVideo, setWithVideo] = useState(true);
  const open = useRef(true);
  /** The Loop tick before recording turned it off. */
  const looped = useRef(false);
  const soundBack = () => {
    setPlaybackMuted(false);
    if (looped.current) animationStore.getState().setLoop(true);
    looped.current = false;
  };
  useEffect(() => {
    open.current = true;
    return () => void (open.current = false);
  }, []);
  // The box was closed while recording: the microphone stops and the video has its sound again.
  useEffect(
    () => () => {
      if (!rec || open.current) return;
      rec.cancel();
      pause();
      soundBack();
    },
    [rec],
  );
  const start = async () => {
    const r = new VoiceRecorder();
    try {
      setBusy(true);
      await r.start();
      if (!open.current) return r.cancel();
      const t = animationStore.getState().time;
      setStartAt(t);
      setRec(r);
      if (withVideo) {
        setPlaybackMuted(true);
        looped.current = animationStore.getState().loop;
        animationStore.getState().setLoop(false);
        play();
      }
    } catch (e) {
      toast((e as Error).message, 'error');
    } finally {
      setBusy(false);
    }
  };
  const stopRec = async () => {
    if (!rec) return;
    pause();
    soundBack();
    setBusy(true);
    try {
      const { src, length } = await rec.stop();
      audio.addClip({ name: 'My voice', kind: 'voice', src, length, start: startAt });
      toast(`Voice added at ${sec(startAt)}.`, 'success');
    } catch (e) {
      toast((e as Error).message, 'error');
    } finally {
      setRec(null);
      setBusy(false);
    }
  };
  if (!VoiceRecorder.supported()) return <p className="note">This browser cannot record sound. You can add a voice file instead.</p>;
  return (
    <div className="row wrap">
      {rec ? (
        <button type="button" className="btn primary recording" onClick={stopRec} disabled={busy}>
          <Icon name="stop" size={13} /> Stop recording
        </button>
      ) : (
        <button type="button" className="btn" onClick={start} disabled={busy} data-testid="record-voice">
          <Icon name="mic" size={13} /> Record my voice
        </button>
      )}
      <label className="check small">
        <input type="checkbox" checked={withVideo} disabled={!!rec} onChange={(e) => setWithVideo(e.target.checked)} /> Play the video while I talk
      </label>
    </div>
  );
}

const LOUDNESS = [
  { name: 'Soft', volume: 0.25 },
  { name: 'Medium', volume: 0.5 },
  { name: 'Loud', volume: 1 },
];

/** Music for the whole video: tap a tune, then set one volume. */
function BackgroundMusic({ duck, preview }: { duck: boolean; preview: ReturnType<typeof usePreview> }) {
  const stored = useDocument((s) => s.doc.audio);
  const selected = useUi((s) => s.audioClipId);
  const time = useAnimation((s) => s.time);
  const playing = useAnimation((s) => s.playing);
  const videoEnd = useDocument((s) => s.doc.timeline.duration);
  const [here, setHere] = useState(false);
  const [loading, setLoading] = useState(false);
  const fileRef = useRef<HTMLInputElement>(null);
  const list = audio.musicClips(stored);
  const current = audio.currentMusic(stored, selected);
  const volume = current?.volume ?? 0.5;
  const canChangeHere = list.length > 0 && time >= 0.5 && time <= videoEnd - 0.5;
  const pick = (t: audio.Tune) => {
    preview.stop();
    if (here && canChangeHere) {
      audio.changeMusicHere(t);
      setHere(false);
      toast(`The music changes to "${t.name}" at ${sec(time)}.`, 'success');
    } else audio.setMusic(t);
  };
  const onFile = async (f: File | undefined) => {
    if (!f) return;
    setLoading(true);
    preview.stop();
    try {
      const c = await audio.setMusicFile(f);
      if (c) toast(`Music: "${c.name}" (${sec(c.length)}).`, 'success');
    } catch (e) {
      toast((e as Error).message, 'error');
    } finally {
      setLoading(false);
      if (fileRef.current) fileRef.current.value = '';
    }
  };
  const own = current && !audio.TUNES.some((t) => t.src === current.src);
  return (
    <section className="music-box" data-testid="background-music">
      {current && (
        <>
          <div className="row wrap music-volume">
            <span className="seg" role="group" aria-label="Music loudness">
              {LOUDNESS.map((l) => (
                <button key={l.name} type="button" className={Math.abs(volume - l.volume) < 0.01 ? 'active' : ''} onClick={() => audio.setMusicVolume(l.volume)} data-testid={`music-${l.name.toLowerCase()}`}>
                  {l.name}
                </button>
              ))}
            </span>
            <button
              type="button"
              className="btn"
              onClick={() => {
                preview.stop();
                togglePlay();
              }}
              data-testid="music-play-video"
            >
              <Icon name={playing ? 'stop' : 'play'} size={12} /> {playing ? 'Stop' : 'Play the video'}
            </button>
          </div>
          <ClipSlider label="Music volume" value={Math.round(volume * 100)} min={0} max={200} step={5} suffix="%" onCommit={(v) => audio.setMusicVolume(v / 100)} />
          <label className="check small">
            <input type="checkbox" checked={duck} onChange={(e) => audio.setDuck(e.target.checked)} /> Make music quieter while a voice talks
          </label>
        </>
      )}
      <div className="music-grid" role="group" aria-label="Background music">
        <button type="button" className={`music-card none ${current ? '' : 'active'}`} onClick={() => current && audio.removeMusic()} aria-pressed={!current} data-testid="music-none">
          <b>No music</b>
        </button>
        {own && (
          <button type="button" className="music-card active" aria-pressed onClick={() => audio.selectClip(current.id)}>
            <b>{current.name}</b>
            <span>My file</span>
          </button>
        )}
        {audio.TUNES.map((t) => {
          const on = current?.src === t.src;
          return (
            <span key={t.src} className={`music-card ${on ? 'active' : ''}`}>
              <button type="button" className="music-pick" onClick={() => pick(t)} aria-pressed={on} title="Play this tune behind the whole video" data-testid={`add-${t.src}`}>
                <b>{t.name}</b>
                <span>{t.mood}</span>
              </button>
              <button type="button" className="icon-btn" aria-label={`Listen to ${t.name}`} title="Listen" onClick={() => preview.toggle(t.src, t.src, 0, Math.max(0.25, volume))}>
                <Icon name={preview.playing === t.src ? 'stop' : 'play'} size={13} />
              </button>
            </span>
          );
        })}
      </div>
      <div className="row wrap">
        <button type="button" className="btn" onClick={() => fileRef.current?.click()} disabled={loading} data-testid="add-music-file">
          <Icon name="music" size={13} /> {loading ? 'Reading the sound…' : 'My own music file'}
        </button>
        {canChangeHere && (
          <label className="check small">
            <input type="checkbox" checked={here} onChange={(e) => setHere(e.target.checked)} data-testid="music-here" /> Next tune I tap begins at {sec(time)}
          </label>
        )}
      </div>
      <input ref={fileRef} type="file" accept={AUDIO_ACCEPT} hidden onChange={(e) => onFile(e.target.files?.[0])} data-testid="music-file-input" />
      <p className="note">
        {list.length > 1 ? `This video has ${list.length} tunes. Tapping a tune changes "${current?.name}" (from ${sec(current?.start ?? 0)}). Pick another one under "Your sounds". ` : ''}
        The music repeats until the video ends. These tunes are free to use on YouTube.
      </p>
    </section>
  );
}

/** A row of ready-made sounds: tap to add, play button to listen. */
function SoundChips({ items, preview }: { items: SoundFile[]; preview: ReturnType<typeof usePreview> }) {
  return (
    <div className="audio-chips">
      {items.map((s) => (
        <span key={s.src} className="audio-chip">
          <button type="button" className="chip" onClick={() => audio.addSoundFile(s.src)} title="Add at the playhead" data-testid={`add-${s.src}`}>
            <Icon name={s.kind === 'voice' ? 'mic' : 'plus'} size={11} /> {s.name}
          </button>
          <button type="button" className="icon-btn" aria-label={`Listen to ${s.name}`} title="Listen" onClick={() => preview.toggle(s.src, s.src)}>
            <Icon name={preview.playing === s.src ? 'stop' : 'play'} size={11} />
          </button>
        </span>
      ))}
    </div>
  );
}

export function AudioDialog() {
  const stored = useDocument((s) => s.doc.audio);
  const settings = stored ?? audioSettings(documentStore.getState().doc);
  const videoEnd = useDocument((s) => s.doc.timeline.duration);
  const selected = useUi((s) => s.audioClipId);
  const preview = usePreview();
  const fileRef = useRef<HTMLInputElement>(null);
  const [fileKind, setFileKind] = useState<AudioKind>('voice');
  const [loading, setLoading] = useState(false);
  const storyLang = useDocument((s) => s.doc.story?.lang ?? 'en');
  const [voiceLang, setVoiceLang] = useState<'en' | 'hi'>(storyLang);
  const clips = settings.clips.filter((c) => !c.auto);
  const autoClips = settings.clips.filter((c) => c.auto);
  const found = settings.clips.find((c) => c.id === selected && !c.auto);
  const clip = found ? liveClip(found, videoEnd) : null;
  const pickFile = (kind: AudioKind) => {
    setFileKind(kind);
    fileRef.current?.click();
  };
  const onFile = async (files: FileList | null) => {
    const f = files?.[0];
    if (!f) return;
    setLoading(true);
    try {
      const c = await audio.addFile(f, fileKind);
      toast(`Added "${c.name}" (${sec(c.length)}).`, 'success');
    } catch (e) {
      toast((e as Error).message, 'error');
    } finally {
      setLoading(false);
      if (fileRef.current) fileRef.current.value = '';
    }
  };
  const autoVolume = autoClips[0]?.volume ?? 0.6;
  return (
    <Dialog title="Sound" wide>
      <p className="note">
        Pick background music, then add your voice or sound effects. Everything you hear here is inside the exported video.
      </p>

      <h3 className="audio-h">Background music</h3>
      <BackgroundMusic duck={settings.duck} preview={preview} />

      <h3 className="audio-h">Add sound</h3>
      <div className="row wrap">
        <button type="button" className="btn" onClick={() => pickFile('voice')} disabled={loading}>
          <Icon name="mic" size={13} /> Voice file
        </button>
        <button type="button" className="btn" onClick={() => pickFile('effect')} disabled={loading}>
          <Icon name="plus" size={13} /> Sound effect file
        </button>
        {loading && <span className="muted small">Reading the sound…</span>}
      </div>
      <input ref={fileRef} type="file" accept={AUDIO_ACCEPT} hidden onChange={(e) => onFile(e.target.files)} />
      <Recorder />

      <h3 className="audio-h">Simple sounds (made by the app)</h3>
      <div className="audio-chips">
        {BUILTIN_SOUNDS.filter((s) => s.kind !== 'music').map((s) => (
          <span key={s.id} className="audio-chip">
            <button type="button" className="chip" onClick={() => audio.addBuiltin(s.id)} title="Add at the playhead" data-testid={`add-${s.id}`}>
              <Icon name="plus" size={11} /> {s.name}
            </button>
            <button type="button" className="icon-btn" aria-label={`Listen to ${s.name}`} title="Listen" onClick={() => preview.toggle(s.id, s.id)}>
              <Icon name={preview.playing === s.id ? 'stop' : 'play'} size={11} />
            </button>
          </span>
        ))}
      </div>

      <h3 className="audio-h">Fun sounds (real instruments)</h3>
      <SoundChips items={SOUND_FILES.filter((s) => s.kind === 'effect')} preview={preview} />

      <h3 className="audio-h">
        Voice clips{' '}
        <span className="seg small" role="group" aria-label="Voice clip language">
          <button type="button" className={`chip ${voiceLang === 'en' ? 'active' : ''}`} onClick={() => setVoiceLang('en')}>
            English
          </button>
          <button type="button" className={`chip ${voiceLang === 'hi' ? 'active' : ''}`} onClick={() => setVoiceLang('hi')} data-testid="voice-clips-hi">
            हिंदी
          </button>
        </span>
      </h3>
      <SoundChips items={SOUND_FILES.filter((s) => s.kind === 'voice' && s.lang === voiceLang)} preview={preview} />
      <p className="note">Tap a clip to add it where the playhead is. Free to use in your videos.</p>

      <h3 className="audio-h">Drawing sounds</h3>
      <div className="row wrap">
        <button type="button" className="btn" onClick={audio.addDrawingSounds} data-testid="add-drawing-sounds">
          <Icon name="pencil" size={13} /> {autoClips.length ? 'Update drawing sounds' : 'Add drawing sounds'}
        </button>
        {autoClips.length > 0 && (
          <>
            <span className="muted small">{autoClips.length} sounds follow the drawing</span>
            <button type="button" className="btn small danger" onClick={audio.removeDrawingSounds}>
              Remove
            </button>
          </>
        )}
      </div>
      {autoClips.length > 0 ? (
        <ClipSlider
          label="Drawing sounds volume"
          value={Math.round(autoVolume * 100)}
          min={0}
          max={200}
          step={5}
          suffix="%"
          onCommit={(v) => audio.setAutoVolume(v / 100)}
        />
      ) : (
        <p className="note">A pencil sound plays while each line draws, and a brush sound while each part is coloured. Press it again after you change the drawing.</p>
      )}

      <h3 className="audio-h">Your sounds</h3>
      {clips.length === 0 ? (
        <p className="note">No sounds yet.</p>
      ) : (
        <div className="audio-list">
          {clips.map((c) => (
            <button key={c.id} type="button" className={`audio-row ${c.kind} ${c.id === selected ? 'active' : ''} ${c.muted ? 'muted' : ''}`} onClick={() => audio.selectClip(c.id === selected ? null : c.id)} data-testid="audio-row">
              <Icon name={c.kind === 'voice' ? 'mic' : c.kind === 'music' ? 'music' : 'plus'} size={12} />
              <span className="audio-row-name">{c.name}</span>
              <span className="muted small">
                {sec(c.start)} – {sec(Math.min(clipEnd(liveClip(c, videoEnd)), videoEnd))} · {Math.round(c.volume * 100)}%{c.muted ? ' · muted' : ''}
              </span>
            </button>
          ))}
        </div>
      )}
      {clip && <ClipEditor clip={clip} preview={preview} />}
    </Dialog>
  );
}
