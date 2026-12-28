/** Letter video → MP4 or WebM file. Frames are drawn one by one at exact times. */
import { drawFilm } from '@/engine/letters/draw';
import { PAGE_H, PAGE_W } from '@/engine/letters/art';
import { planFilm } from '@/engine/letters/film';
import type { LetterVideo } from '@/engine/letters/types';
import { encodeAudio, pickAudioCodec } from '@/services/video/audioTrack';
import { canExportMp4, createBackend, ExportCancelled, type ExportProgress, type VideoContainer } from '@/services/video/videoExport';
import { loadLetterFonts } from './lettersFonts';
import { mixLetters } from './lettersSound';

export interface LetterExport {
  /** Width of the upright video. */
  width: 720 | 1080;
  container: VideoContainer;
}

const FPS = 30;
const sizeOf = (width: number) => ({ width, height: (width * PAGE_H) / PAGE_W, bitrate: width >= 1080 ? 8_000_000 : 4_000_000 });

export const canMakeMp4 = (width: number) => {
  const s = sizeOf(width);
  return canExportMp4(s.width, s.height, FPS, s.bitrate);
};

export async function exportLetters(video: LetterVideo, s: LetterExport, onProgress: (p: ExportProgress) => void, signal: AbortSignal): Promise<{ blob: Blob; warning?: string }> {
  const stopped = () => {
    if (signal.aborted) throw new ExportCancelled();
  };
  const film = planFilm(video);
  const { width, height, bitrate } = sizeOf(s.width);
  const frames = Math.round(film.total * FPS);
  onProgress({ frame: 0, frames, phase: 'sound' });
  await loadLetterFonts();
  const backend = await createBackend(width, height, FPS, bitrate, s.container);
  const codec = backend.setAudio ? await pickAudioCodec(backend.audioCodecs) : null;
  let warning = codec ? undefined : 'This browser cannot add sound to this file type, so the video has no sound. Try the other type.';
  stopped();
  let audio = null;
  if (codec) {
    const mix = await mixLetters(film, frames / FPS);
    if (mix.failed) warning = `${mix.failed} sound${mix.failed > 1 ? 's' : ''} could not be read and were left out.`;
    stopped();
    audio = await encodeAudio(mix.buffer, codec, signal).catch((e) => {
      stopped();
      throw e;
    });
  }
  const canvas = document.createElement('canvas');
  canvas.width = width;
  canvas.height = height;
  const c = canvas.getContext('2d', { alpha: false })!;
  await backend.start(width, height, FPS, bitrate);
  if (audio) backend.setAudio!(audio);
  try {
    for (let i = 0; i < frames; i++) {
      stopped();
      drawFilm(c, film, i / FPS, width / PAGE_W);
      await backend.addFrame(canvas, (i * 1e6) / FPS, 1e6 / FPS, i % (FPS * 2) === 0);
      // Lets the page show the progress and hear "Stop".
      if (i % 5 === 0) {
        onProgress({ frame: i, frames, phase: 'rendering' });
        await new Promise((r) => setTimeout(r));
      }
    }
    onProgress({ frame: frames, frames, phase: 'finishing' });
    return { blob: await backend.finish((frames * 1000) / FPS), warning };
  } catch (e) {
    backend.cancel();
    throw e;
  }
}
