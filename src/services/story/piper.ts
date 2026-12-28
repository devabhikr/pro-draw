/**
 * Free voice maker that runs inside the browser. Three kinds of voices:
 *  - Kokoro: very natural voices (English and Hindi), full quality, about 160 MB once.
 *  - Supertonic 3: newer voices that can laugh and sigh, about 390 MB once.
 *  - Piper: smaller, older voices, about 60 MB once.
 * The first time, the voice and its helper files are downloaded and kept in
 * the browser's storage. After that it works offline. No account, no key, no credits.
 *
 * To sound natural, the text is said one sentence at a time, a little slower
 * for kids, with a real pause between sentences (a longer one after "...").
 */

/** Helper programs (loaded from a public CDN the first time, then kept). */
import { pcSpeak } from './pcVoice';
import { SUPERTONIC_CONFIG, SUPERTONIC_FILES, SUPERTONIC_HOST, dropTags, loadSupertonic, loadSupertonicStyle, supertonicSay, supertonicText, type SupertonicModel, type SupertonicStyle } from './supertonic';

const ORT = 'https://cdn.jsdelivr.net/npm/onnxruntime-web@1.31.1/dist/';
const PHONEMIZE = 'https://cdn.jsdelivr.net/npm/@diffusionstudio/piper-wasm@1.0.0/build/';
/** The free Piper voices. */
const VOICE_HOST = 'https://huggingface.co/rhasspy/piper-voices/resolve/main/';
/** The free Kokoro voices (Apache 2.0). */
const KOKORO_HOST = 'https://huggingface.co/onnx-community/Kokoro-82M-v1.0-ONNX/resolve/main/';
/** Full-quality model (the small squeezed one sounded a bit buzzy). */
const KOKORO_MODEL = KOKORO_HOST + 'onnx/model_fp16.onnx';
const CACHE = 'prodraw-voices-v1';

export interface VoiceInfo {
  id: string;
  lang: 'en' | 'hi';
  name: string;
  engine: 'kokoro' | 'piper' | 'pc' | 'supertonic';
  /** Piper: path of the model on the voice host. Kokoro: the voice's style file. */
  path: string;
  /** Kokoro: the accent the text is read with (en-us, en-gb, hi). */
  accent?: string;
  mb: number;
}

const v = (id: string, name: string, mb = 63): VoiceInfo => {
  const [loc, who, q] = id.split('-');
  const lang = loc.slice(0, 2) as 'en' | 'hi';
  return { id, lang, name: `${name} · small, older`, engine: 'piper', path: `${lang}/${loc}/${who}/${q}/${id}.onnx`, mb };
};
const k = (who: string, name: string): VoiceInfo => {
  const lang = who[0] === 'h' ? 'hi' : 'en';
  return { id: `kokoro-${who}`, lang, name, engine: 'kokoro', path: `${KOKORO_HOST}voices/${who}.bin`, accent: lang === 'hi' ? 'hi' : who[0] === 'b' ? 'en-gb' : 'en-us', mb: 160 };
};
/** Supertonic 3 voice: style F1...F5 (women) or M1...M5 (men). */
const st = (lang: 'en' | 'hi', who: string, extra = ''): VoiceInfo => ({
  id: `st-${lang}-${who}`,
  lang,
  name: `New ${who[0] === 'F' ? 'woman' : 'man'} ${who[1]}${extra} · can laugh/sigh`,
  engine: 'supertonic',
  path: who,
  mb: 390,
});
const stAll = (lang: 'en' | 'hi') => ['F1', 'F2', 'F3', 'F4', 'F5', 'M1', 'M2', 'M3', 'M4', 'M5'].map((w) => st(lang, w));

const pc = (lang: 'en' | 'hi'): VoiceInfo => ({ id: `pc-${lang}`, lang, name: 'PC voice (Chatterbox) · most human, can copy your voice', engine: 'pc', path: '', mb: 0 });

/** The first voice of each language is the default. */
export const VOICES: VoiceInfo[] = [
  k('af_heart', 'Heart (woman, US) · most natural'),
  pc('en'),
  ...stAll('en'),
  k('af_bella', 'Bella (woman, US) · lively'),
  k('bf_emma', 'Emma (woman, UK)'),
  k('am_michael', 'Michael (man, US)'),
  k('am_puck', 'Puck (man, US) · playful'),
  v('en_US-amy-medium', 'Amy (woman, US)'),
  v('en_US-lessac-medium', 'Lessac (woman, US)'),
  v('en_US-ryan-medium', 'Ryan (man, US)'),
  v('en_GB-alba-medium', 'Alba (woman, UK)'),
  st('hi', 'F4'),
  pc('hi'),
  ...stAll('hi').filter((x) => x.path !== 'F4'),
  k('hf_beta', 'Beta (woman) · natural'),
  k('hm_omega', 'Omega (man) · natural'),
  v('hi_IN-priyamvada-medium', 'Priyamvada (woman)'),
  v('hi_IN-pratham-medium', 'Pratham (man)'),
  v('hi_IN-rohan-medium', 'Rohan (man)'),
];

/** Not offered any more. Projects made with them still open, and their voices still play. */
const OLD_VOICES: VoiceInfo[] = [k('hf_alpha', 'Alpha (removed): pick a new voice')];

export const voiceInfo = (id: string) => [...VOICES, ...OLD_VOICES].find((x) => x.id === id);
export const voicesFor = (lang: 'en' | 'hi') => VOICES.filter((x) => x.lang === lang);
/** What the voice box offers: the voices of the language, and the removed one a project still uses. */
export const voiceChoices = (lang: 'en' | 'hi', now: string) => [...OLD_VOICES.filter((x) => x.id === now), ...voicesFor(lang)].map((x) => ({ value: x.id, label: x.name }));
/** The voice of the pen in a talking picture: `now` when it still fits, else not the picture's own, but one that needs no second download. */
export function penVoiceFor(voice: string, lang: 'en' | 'hi', now?: string): string {
  if (now && now !== voice && voiceInfo(now)?.lang === lang) return now;
  const me = voiceInfo(voice);
  const twin = ['F2', 'F4'].map((w) => `st-${lang}-${w}`).find((id) => id !== voice)!;
  if (me?.engine !== 'kokoro') return twin;
  return voicesFor(lang).find((x) => x.engine === 'kokoro' && x.id !== voice)?.id ?? twin;
}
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
  if (info?.engine === 'pc') return true;
  if (!info || !cache) return false;
  const urls =
    info.engine === 'kokoro'
      ? [KOKORO_MODEL, info.path, PHONEMIZE + 'piper_phonemize.data']
      : info.engine === 'supertonic'
        ? [...SUPERTONIC_FILES, ...SUPERTONIC_CONFIG, `voice_styles/${info.path}.json`].map((f) => SUPERTONIC_HOST + f)
        : [VOICE_HOST + info.path, VOICE_HOST + info.path + '.json', PHONEMIZE + 'piper_phonemize.data'];
  urls.push(ORT + 'ort-wasm-simd-threaded.wasm');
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
  /** Kokoro: one style per sentence length (510 rows of 256). */
  style?: Float32Array;
  /** Supertonic: the shared model and this voice's style. */
  st?: { model: SupertonicModel; style: SupertonicStyle };
}
const voices = new Map<string, Promise<Voice>>();
/** The Kokoro model is shared by all its voices. */
let kokoroSession: Promise<any> | null = null;
/** The Supertonic model is shared by all its voices. */
let supertonicModel: Promise<SupertonicModel> | null = null;

function loadVoice(rt: Runtime, id: string, onProgress?: Progress): Promise<Voice> {
  let p = voices.get(id);
  if (!p) {
    const info = voiceInfo(id);
    if (!info) return Promise.reject(new Error(`Unknown voice "${id}".`));
    p = (async () => {
      if (info.engine === 'supertonic') {
        supertonicModel ??= loadSupertonic(rt.ort, getBytes, onProgress);
        supertonicModel.catch(() => (supertonicModel = null));
        const model = await supertonicModel;
        const style = await loadSupertonicStyle(rt.ort, getBytes, info.path);
        return { session: null, st: { model, style }, config: { audio: { sample_rate: model.cfg.ae.sample_rate }, espeak: { voice: info.lang }, inference: { noise_scale: 0, length_scale: 1, noise_w: 0 } } };
      }
      if (info.engine === 'kokoro') {
        const style = new Float32Array(await getBytes(info.path));
        kokoroSession ??= getBytes(KOKORO_MODEL, onProgress).then((m) => rt.ort.InferenceSession.create(new Uint8Array(m)));
        kokoroSession.catch(() => (kokoroSession = null));
        const session = await kokoroSession;
        return { session, style, config: { audio: { sample_rate: 24000 }, espeak: { voice: info.accent! }, inference: { noise_scale: 0, length_scale: 1, noise_w: 0 } } };
      }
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

/** Text to the sounds the voice reads (one small program run per line). */
function phonemize(rt: Runtime, lang: string, text: string): Promise<{ phoneme_ids: number[]; phonemes: string[] }> {
  return new Promise((resolve, reject) => {
    rt.createPhonemize({
      print: (data: string) => {
        try {
          resolve(JSON.parse(data));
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

/** Kokoro's sound letters (IPA) and their numbers. */
const KOKORO_VOCAB: Record<string, number> = Object.fromEntries(
  [...";:,.!?"].map((c, i) => [c, i + 1]).concat([
    ['—', 9], ['…', 10], ['"', 11], ['(', 12], [')', 13], ['“', 14], ['”', 15], [' ', 16], ['̃', 17], ['ʣ', 18], ['ʥ', 19], ['ʦ', 20], ['ʨ', 21], ['ᵝ', 22], ['ꭧ', 23],
    ['A', 24], ['I', 25], ['O', 31], ['Q', 33], ['S', 35], ['T', 36], ['W', 39], ['Y', 41], ['ᵊ', 42],
    ...[...'abcdefghijklmnopqrstuvwxyz'].map((c, i) => [c, 43 + i] as [string, number]).filter(([c]) => c !== 'g'),
    ['ɑ', 69], ['ɐ', 70], ['ɒ', 71], ['æ', 72], ['β', 75], ['ɔ', 76], ['ɕ', 77], ['ç', 78], ['ɖ', 80], ['ð', 81], ['ʤ', 82], ['ə', 83], ['ɚ', 85], ['ɛ', 86], ['ɜ', 87], ['ɟ', 90], ['ɡ', 92],
    ['ɥ', 99], ['ɨ', 101], ['ɪ', 102], ['ʝ', 103], ['ɯ', 110], ['ɰ', 111], ['ŋ', 112], ['ɳ', 113], ['ɲ', 114], ['ɴ', 115], ['ø', 116], ['ɸ', 118], ['θ', 119], ['œ', 120],
    ['ɹ', 123], ['ɾ', 125], ['ɻ', 126], ['ʁ', 128], ['ɽ', 129], ['ʂ', 130], ['ʃ', 131], ['ʈ', 132], ['ʧ', 133], ['ʊ', 135], ['ʋ', 136], ['ʌ', 138], ['ɣ', 139], ['ɤ', 140],
    ['χ', 142], ['ʎ', 143], ['ʒ', 147], ['ʔ', 148], ['ˈ', 156], ['ˌ', 157], ['ː', 158], ['ʰ', 162], ['ʲ', 164], ['↓', 169], ['→', 171], ['↗', 172], ['↘', 173], ['ᵻ', 177],
  ] as [string, number][]),
);

/** Kokoro's numbers for the sound letters (unknown ones are left out, at most 510). */
export function kokoroTokens(phonemes: string): number[] {
  const out: number[] = [];
  for (const c of phonemes) {
    const id = KOKORO_VOCAB[c];
    if (id !== undefined) out.push(id);
  }
  return out.slice(0, 510);
}

/** Speaking speed: a little slow, so kids can follow. */
export const KID_SPEED = 0.9;
/** Pause after a sentence, and after "..." (seconds). */
export const SENTENCE_GAP = 0.35;
export const DOTS_GAP = 0.6;

/** The text in sentences, each with the pause after it. */
export function sentences(text: string): { text: string; gap: number }[] {
  const out: { text: string; gap: number }[] = [];
  const parts = text.replace(/\s+/g, ' ').trim().match(/[^.!?।…]+(?:\.{2,}|…|[.!?।]+)?["'”’)]*|[.!?।…]+/g) ?? [];
  for (const p of parts) {
    const t = p.trim();
    if (!/[\p{L}\p{N}]/u.test(t)) {
      if (out.length && /\.{2,}|…/.test(t)) out[out.length - 1].gap = DOTS_GAP;
      continue;
    }
    // Hindi full stop: the voices read "।" as nothing, so make it a "."
    out.push({ text: t.replace(/।/g, '.'), gap: /(\.{2,}|…)["'”’)]*$/.test(t) ? DOTS_GAP : SENTENCE_GAP });
  }
  return out;
}

/** Cuts the quiet bits at the start and end of a sound. */
export function trimQuiet(pcm: Float32Array, rate: number): Float32Array {
  let peak = 0;
  for (const x of pcm) peak = Math.max(peak, Math.abs(x));
  if (!peak) return pcm.subarray(0, 0);
  const lim = peak * 0.02;
  let a = 0;
  let b = pcm.length - 1;
  while (a < b && Math.abs(pcm[a]) < lim) a++;
  while (b > a && Math.abs(pcm[b]) < lim) b--;
  // Keep a tiny bit around the words so they don't start or end sharply.
  const keep = Math.round(rate * 0.04);
  return pcm.subarray(Math.max(0, a - keep), Math.min(pcm.length, b + 1 + keep));
}

/** Sentences joined with their pauses, with soft edges. */
export function joinSentences(parts: { pcm: Float32Array; gap: number }[], rate: number): Float32Array {
  const lead = Math.round(rate * 0.05);
  const tail = Math.round(rate * 0.12);
  const fade = Math.round(rate * 0.01);
  let n = lead + tail;
  parts.forEach((p, i) => (n += p.pcm.length + (i < parts.length - 1 ? Math.round(rate * p.gap) : 0)));
  const out = new Float32Array(n);
  let at = lead;
  parts.forEach((p, i) => {
    const len = p.pcm.length;
    for (let j = 0; j < len; j++) out[at + j] = p.pcm[j] * Math.min(1, j / fade, (len - 1 - j) / fade);
    at += len + (i < parts.length - 1 ? Math.round(rate * p.gap) : 0);
  });
  return out;
}

/** Says one sentence. */
async function sayOne(rt: Runtime, voice: Voice, info: VoiceInfo, text: string, speed = 1): Promise<Float32Array> {
  const { session, config } = voice;
  if (voice.st) {
    const { pcm, rate } = await supertonicSay(rt.ort, voice.st.model, voice.st.style, text, info.lang, speed);
    return trimQuiet(pcm, rate);
  }
  const ort = rt.ort;
  const big = (a: number[]) => BigInt64Array.from(a.map((n) => BigInt(n)));
  const ph = await phonemize(rt, config.espeak.voice, text);
  const feeds: Record<string, unknown> = {};
  if (info.engine === 'kokoro') {
    const tokens = kokoroTokens(ph.phonemes.join(''));
    if (!tokens.length) return new Float32Array(0);
    const row = Math.min(tokens.length, 510) - 1;
    const ids = [0, ...tokens, 0];
    feeds[session.inputNames.includes('tokens') ? 'tokens' : 'input_ids'] = new ort.Tensor('int64', big(ids), [1, ids.length]);
    feeds.style = new ort.Tensor('float32', voice.style!.slice(row * 256, row * 256 + 256), [1, 256]);
    feeds.speed = new ort.Tensor('float32', Float32Array.from([KID_SPEED * speed]), [1]);
  } else {
    const ids = ph.phoneme_ids;
    feeds.input = new ort.Tensor('int64', big(ids), [1, ids.length]);
    feeds.input_lengths = new ort.Tensor('int64', big([ids.length]));
    feeds.scales = new ort.Tensor('float32', Float32Array.from([config.inference.noise_scale, config.inference.length_scale / (KID_SPEED * speed), config.inference.noise_w]));
    if ((config.num_speakers ?? 1) > 1) feeds.sid = new ort.Tensor('int64', big([0]));
  }
  const out = await session.run(feeds);
  return trimQuiet(Float32Array.from(out[session.outputNames[0]].data as Float32Array), config.audio.sample_rate);
}

/** How much higher the cute voice of a talking picture is. */
export const CUTE_PITCH = 1.22;
/** The cute voice also talks a little slower, so small kids can follow. */
const CUTE_SPEED = 0.86;

export const CANNOT_SAY = 'The voice could not say';

/**
 * The small Kokoro model sometimes gives no sound at all for a sentence (its half-size numbers
 * run over). A tiny change of speed gives a good one, so it is tried again. Null: never a sound.
 */
export async function firstSound(say: (speed: number) => Promise<Float32Array>): Promise<Float32Array | null> {
  for (const k of [1, 1.06, 0.95, 1.12, 0.9]) {
    const pcm = await say(k);
    if (pcm.length) return pcm;
  }
  return null;
}

/**
 * Says the text with the voice, one sentence at a time with pauses. Gives a WAV sound.
 * `pitch` over 1: it speaks much slower and is then played faster, so it gets higher but not quicker.
 * `pace` under 1: slower talking.
 */
export async function speak(id: string, text: string, onProgress?: Progress, pcOpts?: { ref?: string; expressive?: number }, pitch = 1, pace = 1): Promise<Blob> {
  const pcInfo = voiceInfo(id);
  if (pcInfo?.engine === 'pc') return pcSpeak(text, pcInfo.lang, pcOpts?.ref, pcOpts?.expressive);
  await prepareVoice(id, onProgress);
  const rt = await loadRuntime();
  const voice = await loadVoice(rt, id);
  const info = voiceInfo(id)!;
  const rate = voice.config.audio.sample_rate;
  const parts: { pcm: Float32Array; gap: number }[] = [];
  const said = info.engine === 'supertonic' ? supertonicText(text) : dropTags(text);
  for (const s of sentences(said)) {
    const pcm = await firstSound((k) => sayOne(rt, voice, info, s.text, (pitch > 1 ? CUTE_SPEED / pitch : 1) * pace * k));
    if (!pcm) throw new Error(`${CANNOT_SAY} "${s.text}".`);
    parts.push({ pcm, gap: s.gap });
  }
  return wavBlob(joinSentences(parts, rate), Math.round(rate * pitch));
}
