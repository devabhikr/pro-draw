/// <reference lib="webworker" />
/** Makes the free voices off the main thread, so the page never freezes while a line is made. */
import { speak } from './piper';

export interface VoiceRequest {
  n: number;
  voice: string;
  text: string;
  pitch: number;
  /** Under 1: slower talking. */
  pace: number;
}
export interface VoiceReply {
  n: number;
  progress?: [loaded: number, total: number];
  wav?: Blob;
  error?: string;
}

const reply = (m: VoiceReply) => self.postMessage(m);

self.onmessage = async (e: MessageEvent<VoiceRequest>) => {
  const { n, voice, text, pitch, pace } = e.data;
  try {
    reply({ n, wav: await speak(voice, text, (loaded, total) => reply({ n, progress: [loaded, total] }), undefined, pitch, pace) });
  } catch (err) {
    reply({ n, error: (err as Error)?.message || String(err) });
  }
};
