/** "Whole video": voices, speed, music, what is on and off, first and last page. */
import type { Film } from '@/engine/letters/film';
import type { LetterVideo, PageLineKey } from '@/engine/letters/types';
import { usesShapes } from '@/engine/letters/video';
import { SOUND_FILES } from '@/services/audio/soundFiles';
import { LETTER_VOICES } from '@/services/letters/lettersVoices';
import { lettersStore } from '@/stores/lettersStore';
import { Select, Slider } from '../common/Fields';
import { LettersVoiceFile } from './LettersVoiceFile';
import { LineEditor, type LineTools } from './LineEditor';

const MUSIC = [{ value: '', label: 'No music' }, ...SOUND_FILES.filter((s) => s.kind === 'music').map((s) => ({ value: s.src, label: `${s.name} (${s.mood})` }))];

const set = <K extends keyof LetterVideo>(key: K, value: LetterVideo[K]) => lettersStore.getState().change(key, (v) => ({ ...v, [key]: value }));

function Check({ video, name, label }: { video: LetterVideo; name: 'effects' | 'dance' | 'glow' | 'firstPage' | 'lastPage'; label: string }) {
  return (
    <label className="check">
      <input type="checkbox" data-testid={`letters-${name}`} checked={video[name]} onChange={(e) => set(name, e.target.checked)} /> {label}
    </label>
  );
}

function Words({ video, name, label }: { video: LetterVideo; name: 'title' | 'subtitle' | 'endTitle'; label: string }) {
  return (
    <label className="field">
      <span className="field-label">{label}</span>
      <input type="text" value={video[name]} maxLength={40} onChange={(e) => set(name, e.target.value)} />
    </label>
  );
}

const percent = (v: number) => Math.round(v * 100);

export function VideoTab({ video, film, tools }: { video: LetterVideo; film: Film; tools: LineTools }) {
  const line = (k: PageLineKey, label: string) => <LineEditor key={k} video={video} line={{ item: null, line: k }} label={label} tools={tools} />;
  return (
    <>
      <h4>Speed</h4>
      <Slider label="Drawing speed" min={50} max={200} step={10} suffix="%" value={percent(video.speed)} onChange={(v) => set('speed', v / 100)} />
      <Slider label="Picture stays" min={0} max={4} step={0.25} suffix=" s" value={video.hold} onChange={(v) => set('hold', v)} />
      <h4>Voice</h4>
      <Select label="Pencil's voice" value={video.penVoice} options={LETTER_VOICES} onChange={(v) => set('penVoice', v)} />
      <Select label="Pictures' voice" value={video.pictureVoice} options={LETTER_VOICES} onChange={(v) => set('pictureVoice', v)} />
      <LettersVoiceFile video={video} film={film} listen={tools.listen} />
      <Slider label="Voice volume" min={0} max={150} step={5} suffix="%" value={percent(video.voiceVolume)} onChange={(v) => set('voiceVolume', v / 100)} />
      <h4>Music and sounds</h4>
      <Select label="Music" value={video.music} options={MUSIC} onChange={(v) => set('music', v)} />
      {video.music && <Slider label="Music volume" min={0} max={200} step={5} suffix="%" value={percent(video.musicVolume)} onChange={(v) => set('musicVolume', v / 100)} />}
      <Check video={video} name="effects" label="Pencil, brush and fun sounds" />
      <h4>Fun</h4>
      <Check video={video} name="dance" label="Pictures dance" />
      <Check video={video} name="glow" label="The number glows inside the picture" />
      <h4>First page</h4>
      <Check video={video} name="firstPage" label="Show the first page" />
      {video.firstPage && (
        <>
          <Words video={video} name="title" label="Big words" />
          <Words video={video} name="subtitle" label="Small words" />
          {line('intro', 'First page says')}
        </>
      )}
      {usesShapes(video) && (
        <>
          <h4>Shape names</h4>
          {line('shape1', 'Circle')}
          {line('shape2', 'Triangle')}
          {line('shape3', 'Square')}
        </>
      )}
      <h4>Last page</h4>
      <Check video={video} name="lastPage" label="Show all pictures together at the end" />
      {video.lastPage && (
        <>
          <Words video={video} name="endTitle" label="Words on top" />
          {line('recap', 'Last page says')}
          {line('bye', 'Goodbye')}
        </>
      )}
    </>
  );
}
