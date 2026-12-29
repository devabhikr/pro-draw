/** One line that is said: its words, and its voice (ready, made, recorded or from a file). */
import { useRef } from 'react';
import type { LetterVideo } from '@/engine/letters/types';
import { clipFor, lineAt, withLine, type LineRef } from '@/engine/letters/video';
import { AUDIO_ACCEPT, readAudioBlob, VoiceRecorder } from '@/services/audio/audioSources';
import { clipOf } from '@/services/letters/lettersVoices';
import { lettersStore } from '@/stores/lettersStore';
import { toast } from '@/stores/uiStore';
import { IconButton } from '../common/Fields';
import type { useListen } from '../dialogs/StoryDialog';

export interface Recording {
  id: string;
  recorder: VoiceRecorder;
}
export interface LineTools {
  listen: ReturnType<typeof useListen>;
  recording: Recording | null;
  setRecording: (r: Recording | null) => void;
  /** Stops the preview, so it is not heard in the recording. */
  pause: () => void;
}

export function LineEditor({ video, line, label, tools }: { video: LetterVideo; line: LineRef; label: string; tools: LineTools }) {
  const file = useRef<HTMLInputElement>(null);
  const now = lineAt(video, line);
  if (!now) return null;
  const { listen, recording, setRecording, pause } = tools;
  const id = `${line.item?.key ?? 'page'}-${line.line}`;
  const mine = recording?.id === id;
  const clip = clipFor(video, line);
  const status = video.fullVoice && now.full ? 'My voice file' : now.own ? 'My voice' : clip ? 'Voice ready' : now.text.trim() ? 'Needs voice' : 'Quiet';

  /** The line can have changed while the sound was read. */
  const keep = async (sound: Promise<{ src: string; length: number }>) => {
    try {
      const own = await clipOf(await sound);
      lettersStore.getState().change(`voice ${id}`, (v) => {
        const item = line.item && v.items.find((i) => i.key === line.item!.key);
        if (line.item && !item) return v;
        const ref = (item ? { item, line: line.line } : line) as LineRef;
        return withLine(v, ref, { ...lineAt(v, ref)!, own, full: undefined });
      });
    } catch (e) {
      toast((e as Error).message, 'error');
    }
  };
  const record = async () => {
    pause();
    if (mine) {
      setRecording(null);
      return keep(recording.recorder.stop());
    }
    const recorder = new VoiceRecorder();
    try {
      await recorder.start();
      setRecording({ id, recorder });
    } catch (e) {
      toast((e as Error).message, 'error');
    }
  };

  return (
    <div className="lv-line" data-testid={`letters-line-${line.line}`}>
      <div className="lv-line-head">
        <span>{label}</span>
        <span className={`small ${clip ? 'lv-ok' : status === 'Needs voice' ? 'lv-need' : 'muted'}`}>{status}</span>
      </div>
      <textarea
        rows={2}
        maxLength={200}
        value={now.text}
        aria-label={label}
        placeholder="Nothing is said here"
        onChange={(e) => {
          const text = e.target.value;
          lettersStore.getState().change(`text ${id}`, (v) => withLine(v, line, { ...now, text }));
        }}
      />
      <div className="lv-line-tools">
        <IconButton icon={listen.playing === id ? 'stop' : 'play'} title="Listen" disabled={!clip} onClick={() => (pause(), void listen.toggle(id, clip!.src, 1))} />
        {VoiceRecorder.supported() && <IconButton icon={mine ? 'stop' : 'mic'} className={mine ? 'recording' : ''} title={mine ? 'Stop recording' : 'Record my own voice'} disabled={!!recording && !mine} onClick={() => void record()} />}
        <IconButton icon="open" title="Use a sound file" onClick={() => file.current?.click()} />
        {now.own && <IconButton icon="trash" title="Remove my voice" onClick={() => lettersStore.getState().change(`voice off ${id}`, (v) => withLine(v, line, { ...now, own: undefined }))} />}
        {mine && <span className="small lv-need">Recording… tap ■ to stop</span>}
      </div>
      <input
        ref={file}
        type="file"
        accept={AUDIO_ACCEPT}
        hidden
        onChange={(e) => {
          const f = e.target.files?.[0];
          e.target.value = '';
          if (f) void keep(readAudioBlob(f));
        }}
      />
    </div>
  );
}
