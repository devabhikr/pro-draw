/**
 * Free voice maker that runs inside the browser (Piper text to speech).
 * The first time, the voice and its helper files are downloaded (about 60 MB)
 * and kept in the browser's storage. After that it works offline.
 * No account, no key, no credits.
 */

/** Helper programs (loaded from a public CDN the first time, then kept). */
const ORT = 'https://cdn.jsdelivr.net/npm/onnxruntime-web@1.31.1/dist/';
const PHONEMIZE = 'https://cdn.jsdelivr.net/npm/@diffusionstudio/piper-wasm@1.0.0/build/';
/** The free Piper voices. */
const VOICE_HOST = 'https://huggingface.co/rhasspy/piper-voices/resolve/main/';
const CACHE = 'prodraw-voices-v1';

export interface VoiceInfo {
  id: string;
  lang: 'en' | 'hi';
  name: string;
  /** Path of the model on the voice host. */
  path: string;
  mb: number;
}

const v = (id: string, name: string, mb = 63): VoiceInfo => {
  const [loc, who, q] = id.split('-');
  const lang = loc.slice(0, 2) as 'en' | 'hi';
  return { id, lang, name, path: `${lang}/${loc}/${who}/${q}/${id}.onnx`, mb };
};

export const VOICES: VoiceInfo[] = [
  v('en_US-amy-medium', 'Amy (woman, US)'),
  v('en_US-lessac-medium', 'Lessac (woman, US)'),
  v('en_US-ryan-medium', 'Ryan (man, US)'),
  v('en_GB-alba-medium', 'Alba (woman, UK)'),
  v('hi_IN-priyamvada-medium', 'Priyamvada (woman)'),
  v('hi_IN-pratham-medium', 'Pratham (man)'),
  v('hi_IN-rohan-medium', 'Rohan (man)'),
];

export const voiceInfo = (id: string) => VOICES.find((x) => x.id === id);
export const voicesFor = (lang: 'en' | 'hi') => VOICES.filter((x) => x.lang === lang);
export const defaultVoice = (lang: 'en' | 'hi') => voicesFor(lang)[0].id;

/** Called while files download: bytes so far and total (total 0 when not known). */
export type Progress = (loaded: number, total: number) => void;

async function openCache(): Promise<Cache | null> {
  try {
    return typeof caches === 'undefined' ? null : await caches.open(CACHE);
  } catch {
    return null;
  }
}

/** A file's bytes: from the browser's storage, or downloaded once and kept. */
async function getBytes(url: string, onProgress?: Progress): Promise<ArrayBuffer> {
  const cache = await openCache();
  const hit = await cache?.match(url);
  if (hit) return hit.arrayBuffer();
  let res: Response;
  try {
    res = await fetch(url);
  } catch {
    throw new Error('Could not download the voice. Connect to the internet once to get it; after that it works offline.');
  }
  if (!res.ok) throw new Error(`Could not download the voice (error ${res.status}).`);
  const total = Number(res.headers.get('content-length')) || 0;
  let bytes: ArrayBuffer;
  if (res.body && onProgress) {
    const reader = res.body.getReader();
    const parts: Uint8Array[] = [];
    let loaded = 0;
    for (;;) {
      const { done, value } = await reader.read();
      if (done) break;
      parts.push(value);
      loaded += value.length;
      onProgress(loaded, total);
    }
    const all = new Uint8Array(loaded);
    let at = 0;
    for (const p of parts) {
      all.set(p, at);
      at += p.length;
    }
    bytes = all.buffer;
  } else bytes = await res.arrayBuffer();
  try {
    await cache?.put(url, new Response(bytes.slice(0), { headers: { 'content-type': res.headers.get('content-type') ?? 'application/octet-stream' } }));
  } catch {
    // Storage full or blocked: it still works now, it just downloads again next time.
  }
  return bytes;
}

const blobUrl = async (url: string, type: string, onProgress?: Progress) => URL.createObjectURL(new Blob([await getBytes(url, onProgress)], { type }));

/** True when this voice is already kept in the browser (no download needed). */
export async function voiceDownloaded(id: string): Promise<boolean> {
  const info = voiceInfo(id);
  const cache = await openCache();
  if (!info || !cache) return false;
  const urls = [VOICE_HOST + info.path, VOICE_HOST + info.path + '.json', ORT + 'ort-wasm-simd-threaded.wasm', PHONEMIZE + 'piper_phonemize.data'];
  for (const u of urls) if (!(await cache.match(u))) return false;
  return true;
}

interface Runtime {
  ort: any;
  createPhonemize: (opts: any) => Promise<any>;
  wasm: string;
  data: string;
}
let runtime: Promise<Runtime> | null = null;

function loadRuntime(onProgress?: Progress): Promise<Runtime> {
  runtime ??= (async () => {
    const ort = await import(/* @vite-ignore */ await blobUrl(ORT + 'ort.wasm.min.mjs', 'text/javascript'));
    ort.env.wasm.numThreads = 1;
    ort.env.wasm.wasmPaths = {
      mjs: await blobUrl(ORT + 'ort-wasm-simd-threaded.mjs', 'text/javascript'),
      wasm: await blobUrl(ORT + 'ort-wasm-simd-threaded.wasm', 'application/wasm', onProgress),
    };
    const js = new TextDecoder().decode(await getBytes(PHONEMIZE + 'piper_phonemize.js'));
    const mod = await import(/* @vite-ignore */ URL.createObjectURL(new Blob([js + '\nexport default createPiperPhonemize;'], { type: 'text/javascript' })));
    return {
      ort,
      createPhonemize: mod.default,
      wasm: await blobUrl(PHONEMIZE + 'piper_phonemize.wasm', 'application/wasm'),
      data: await blobUrl(PHONEMIZE + 'piper_phonemize.data', 'application/octet-stream', onProgress),
    };
  })();
  runtime.catch(() => (runtime = null));
  return runtime;
}

interface Voice {
  session: any;
  config: { audio: { sample_rate: number }; espeak: { voice: string }; inference: { noise_scale: number; length_scale: number; noise_w: number }; num_speakers?: number };
}
const voices = new Map<string, Promise<Voice>>();

function loadVoice(rt: Runtime, id: string, onProgress?: Progress): Promise<Voice> {
  let p = voices.get(id);
  if (!p) {
    const info = voiceInfo(id);
    if (!info) return Promise.reject(new Error(`Unknown voice "${id}".`));
    p = (async () => {
      const config = JSON.parse(new TextDecoder().decode(await getBytes(VOICE_HOST + info.path + '.json')));
      const model = await getBytes(VOICE_HOST + info.path, onProgress);
      const session = await rt.ort.InferenceSession.create(new Uint8Array(model));
      return { session, config };
    })();
    p.catch(() => voices.delete(id));
    voices.set(id, p);
  }
  return p;
}

/** Text to the sounds Piper reads (one small program run per line). */
function phonemeIds(rt: Runtime, lang: string, text: string): Promise<number[]> {
  return new Promise((resolve, reject) => {
    rt.createPhonemize({
      print: (data: string) => {
        try {
          resolve(JSON.parse(data).phoneme_ids);
        } catch (e) {
          reject(e);
        }
      },
      printErr: (m: string) => reject(new Error(m)),
      locateFile: (u: string) => (u.endsWith('.wasm') ? rt.wasm : u.endsWith('.data') ? rt.data : u),
    })
      .then((m: any) => m.callMain(['-l', lang, '--input', JSON.stringify([{ text }]), '--espeak_data', '/espeak-ng-data']))
      .catch(reject);
  });
}

/** 16-bit mono WAV file from sound samples. */
export function wavBlob(pcm: Float32Array, sampleRate: number): Blob {
  const buf = new ArrayBuffer(44 + pcm.length * 2);
  const dv = new DataView(buf);
  const str = (o: number, s: string) => [...s].forEach((c, i) => dv.setUint8(o + i, c.charCodeAt(0)));
  str(0, 'RIFF');
  dv.setUint32(4, 36 + pcm.length * 2, true);
  str(8, 'WAVE');
  str(12, 'fmt ');
  dv.setUint32(16, 16, true);
  dv.setUint16(20, 1, true);
  dv.setUint16(22, 1, true);
  dv.setUint32(24, sampleRate, true);
  dv.setUint32(28, sampleRate * 2, true);
  dv.setUint16(32, 2, true);
  dv.setUint16(34, 16, true);
  str(36, 'data');
  dv.setUint32(40, pcm.length * 2, true);
  for (let i = 0; i < pcm.length; i++) dv.setInt16(44 + i * 2, Math.max(-1, Math.min(1, pcm[i])) * 0x7fff, true);
  return new Blob([buf], { type: 'audio/wav' });
}

/** Gets the helper files and the voice ready (downloads them the first time). */
export async function prepareVoice(id: string, onProgress?: Progress): Promise<void> {
  const info = voiceInfo(id);
  const size = (info?.mb ?? 60) * 1048576 + 25 * 1048576;
  // One progress bar over all the files: runtime pieces, then the voice.
  let base = 0;
  let last = 0;
  const step: Progress = (loaded) => {
    last = loaded;
    onProgress?.(Math.min(size, base + loaded), size);
  };
  const rt = await loadRuntime(step);
  base += last;
  last = 0;
  await loadVoice(rt, id, step);
  onProgress?.(size, size);
}

/** Says the text with the voice. Gives a WAV sound. */
export async function speak(id: string, text: string, onProgress?: Progress): Promise<Blob> {
  await prepareVoice(id, onProgress);
  const rt = await loadRuntime();
  const { session, config } = await loadVoice(rt, id);
  const ids = await phonemeIds(rt, config.espeak.voice, text.trim());
  const ort = rt.ort;
  const big = (a: number[]) => BigInt64Array.from(a.map((n) => BigInt(n)));
  const feeds: Record<string, unknown> = {
    input: new ort.Tensor('int64', big(ids), [1, ids.length]),
    input_lengths: new ort.Tensor('int64', big([ids.length])),
    scales: new ort.Tensor('float32', Float32Array.from([config.inference.noise_scale, config.inference.length_scale, config.inference.noise_w])),
  };
  if ((config.num_speakers ?? 1) > 1) feeds.sid = new ort.Tensor('int64', big([0]));
  const out = await session.run(feeds);
  const pcm = (out.output ?? out[session.outputNames[0]]).data as Float32Array;
  return wavBlob(pcm, config.audio.sample_rate);
}
