/** "Export": makes the video file. */
import { useEffect, useRef, useState } from 'react';
import type { LetterVideo } from '@/engine/letters/types';
import { SETS } from '@/engine/letters/video';
import { downloadBlob, safeFileName } from '@/services/exportService';
import { canMakeMp4, exportLetters, type LetterExport } from '@/services/letters/lettersExport';
import { ExportCancelled, type ExportProgress } from '@/services/video/videoExport';
import { toast } from '@/stores/uiStore';
import { Icon } from '../common/Icon';
import { Select } from '../common/Fields';

export function ExportTab({ video, missing, pause }: { video: LetterVideo; missing: number; pause: () => void }) {
  const [width, setWidth] = useState<LetterExport['width']>(1080);
  const [container, setContainer] = useState<LetterExport['container']>('mp4');
  const [mp4, setMp4] = useState(true);
  const [progress, setProgress] = useState<ExportProgress | null>(null);
  const stop = useRef<AbortController | null>(null);
  useEffect(() => () => stop.current?.abort(), []);
  useEffect(() => {
    let live = true;
    void canMakeMp4(width).then((ok) => {
      if (!live) return;
      setMp4(ok);
      if (!ok) setContainer('webm');
    });
    return () => {
      live = false;
    };
  }, [width]);
  const empty = !video.items.some((i) => i.on);

  const start = async () => {
    pause();
    stop.current = new AbortController();
    try {
      const { blob, warning } = await exportLetters(video, { width, container }, setProgress, stop.current.signal);
      downloadBlob(blob, `${safeFileName(SETS.find((s) => s.id === video.set)!.name)}.${container}`);
      toast(warning ?? `Your video is ready (${(blob.size / 1048576).toFixed(1)} MB). Look in your downloads.`, warning ? 'warning' : 'success');
    } catch (e) {
      if (!(e instanceof ExportCancelled)) toast(`The video could not be made: ${(e as Error).message}`, 'error');
    } finally {
      setProgress(null);
    }
  };

  const done = progress ? progress.frame / progress.frames : 0;
  return (
    <>
      <Select
        label="Size"
        value={String(width)}
        options={[
          { value: '1080', label: '1080 × 1920 (best for Shorts)' },
          { value: '720', label: '720 × 1280 (smaller, faster)' },
        ]}
        onChange={(v) => setWidth(Number(v) as LetterExport['width'])}
      />
      <Select
        label="File type"
        value={container}
        options={[
          { value: 'mp4', label: mp4 ? 'MP4 (plays everywhere)' : 'MP4 (not in this browser)', disabled: !mp4 },
          { value: 'webm', label: 'WebM' },
        ]}
        onChange={setContainer}
      />
      {missing > 0 && <p className="note warn">{missing === 1 ? '1 line has' : `${missing} lines have`} no voice yet, so the video is quiet there. Tap "Make voices" first.</p>}
      {empty && <p className="note warn">Every picture is off. Turn on at least one in the list.</p>}
      {progress ? (
        <>
          <div className="progress">
            <div className="progress-bar" style={{ width: `${done * 100}%` }} />
            <span>{progress.phase === 'sound' ? 'Mixing the sound…' : progress.phase === 'finishing' ? 'Finishing…' : `${Math.round(done * 100)}%`}</span>
          </div>
          <p className="small muted">Keep this page open until it is done.</p>
          <button type="button" className="btn" onClick={() => stop.current?.abort()}>
            Stop
          </button>
        </>
      ) : (
        <button type="button" className="btn primary" data-testid="letters-export" disabled={empty} onClick={() => void start()}>
          <Icon name="export" size={16} /> Make the video
        </button>
      )}
    </>
  );
}
