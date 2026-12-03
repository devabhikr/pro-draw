/**
 * PC voice: a very human voice (Chatterbox) made by a small helper program on
 * your own computer (see voice-helper/ and public/prodraw-voice-setup.bat).
 * The app sends each line to it and gets the sound back. Free, no account.
 */
export const PC_VOICE_URL = 'http://127.0.0.1:7861';
/** The one-file setup for Windows (served next to the app). */
export const PC_SETUP_FILE = 'prodraw-voice-setup.bat';

export interface PcHealth {
  ok: boolean;
  device?: string;
}

/** Is the helper running? */
export async function pcHealth(url = PC_VOICE_URL): Promise<PcHealth> {
  try {
    const ctl = new AbortController();
    const t = setTimeout(() => ctl.abort(), 2500);
    const res = await fetch(`${url}/health`, { signal: ctl.signal });
    clearTimeout(t);
    const j = await res.json();
    return { ok: !!j.ok && j.app === 'prodraw-voice', device: j.device };
  } catch {
    return { ok: false };
  }
}

const NOT_RUNNING = 'The PC voice is not running. Double-click "Start ProDraw Voice" on your Desktop, wait until it says ready, then try again.';

/** Says the text with the PC voice. `ref`: your voice clip (WAV data URL) to copy. */
export async function pcSpeak(text: string, lang: 'en' | 'hi', ref?: string, expressive = 0.5, url = PC_VOICE_URL): Promise<Blob> {
  let res: Response;
  try {
    res = await fetch(`${url}/speak`, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ text, lang, ref, expressive }) });
  } catch {
    throw new Error(NOT_RUNNING);
  }
  if (!res.ok) {
    let msg = `error ${res.status}`;
    try {
      msg = (await res.json()).error ?? msg;
    } catch {
      // not JSON
    }
    throw new Error(`The PC voice could not make this line: ${msg}`);
  }
  return res.blob();
}

/** Expressive levels for the PC voice. */
export const PC_STYLES = [
  { value: 0.35, label: 'Calm' },
  { value: 0.5, label: 'Normal' },
  { value: 0.8, label: 'Lively' },
];
