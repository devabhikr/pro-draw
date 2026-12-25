/**
 * Supertonic 3: free voices that run inside the browser (English, Hindi and more).
 * The voice can also laugh, breathe and sigh: write <laugh>, <breath> or <sigh>
 * (or [laughs], [sighs]...) in a line.
 *
 * Model by Supertone Inc. (OpenRAIL-M licence), sample code MIT. It is about
 * 390 MB, downloaded once and then kept in the browser's storage.
 */

/** Pinned so the files never change under us. */
export const SUPERTONIC_HOST = 'https://huggingface.co/supertone-oss-archive/supertonic-3/resolve/aafc6e32416a594460b32413efc49d7fe4ce6d46/';
export const SUPERTONIC_FILES = ['onnx/duration_predictor.onnx', 'onnx/text_encoder.onnx', 'onnx/vector_estimator.onnx', 'onnx/vocoder.onnx'];
export const SUPERTONIC_CONFIG = ['onnx/tts.json', 'onnx/unicode_indexer.json'];
/** Quality steps: more is cleaner but slower. */
const STEPS = 10;
/** The model's normal speed is 1.05; a little slower so kids can follow. */
const SPEED = 0.95;

const TAGS: Record<string, string> = { laugh: '<laugh>', laughs: '<laugh>', laughing: '<laugh>', giggles: '<laugh>', chuckles: '<laugh>', breath: '<breath>', breathes: '<breath>', inhales: '<breath>', sigh: '<sigh>', sighs: '<sigh>' };

/** Tags written as [laughs], (laughs) or <laugh> become the voice's own tags; other tags are dropped. */
export function supertonicText(text: string): string {
  return text
    .replace(/[[(<]\s*([a-z ]+?)\s*[\])>]/gi, (_m, w: string) => {
      const t = TAGS[w.toLowerCase().replace(/\s+/g, '')];
      return t ? ` ${t} ` : ' ';
    })
    .replace(/\s+/g, ' ')
    .trim();
}

/** For the other voices: [laughs] and <laugh> tags would be read out loud, so they are left out. */
export function dropTags(text: string): string {
  return text.replace(/\[[^\]]*\]|<[a-z ]+>/gi, ' ').replace(/\s+([,.!?।])/g, '$1').replace(/\s+/g, ' ').trim();
}

/** The model's text cleaning (from Supertone's sample code, shortened). */
export function prepText(text: string, lang: string): string {
  let t = text.normalize('NFKD');
  t = t.replace(/[\u{1F300}-\u{1FAFF}\u{2600}-\u{27BF}]/gu, '');
  const swap: Record<string, string> = { '–': '-', '‑': '-', '—': '-', _: ' ', '“': '"', '”': '"', '‘': "'", '’': "'", '´': "'", '`': "'", '[': ' ', ']': ' ', '|': ' ', '/': ' ', '#': ' ', '→': ' ', '←': ' ' };
  for (const [a, b] of Object.entries(swap)) t = t.split(a).join(b);
  t = t.replace(/[♥☆♡©\\]/g, '').replace(/@/g, ' at ');
  t = t.replace(/ ([,.!?;:'])/g, '$1').replace(/\s+/g, ' ').trim();
  if (!/[.!?;:,'"')\]}…>]$/.test(t)) t += '.';
  return `<${lang}>${t}</${lang}>`;
}

export interface SupertonicModel {
  dp: any;
  enc: any;
  est: any;
  voc: any;
  cfg: any;
  indexer: number[];
}

export interface SupertonicStyle {
  ttl: any;
  dp: any;
}

type Bytes = (url: string, onProgress?: (loaded: number, total: number) => void) => Promise<ArrayBuffer>;

/** Loads the four model parts (downloads them the first time). */
export async function loadSupertonic(ort: any, getBytes: Bytes, onProgress?: (loaded: number, total: number) => void): Promise<SupertonicModel> {
  const json = async (p: string) => JSON.parse(new TextDecoder().decode(await getBytes(SUPERTONIC_HOST + p)));
  const [cfg, indexer] = await Promise.all(SUPERTONIC_CONFIG.map(json));
  const sessions: any[] = [];
  let base = 0;
  for (const f of SUPERTONIC_FILES) {
    let last = 0;
    const bytes = await getBytes(SUPERTONIC_HOST + f, (l) => {
      last = l;
      onProgress?.(base + l, 0);
    });
    base += last;
    sessions.push(await ort.InferenceSession.create(new Uint8Array(bytes)));
  }
  const [dp, enc, est, voc] = sessions;
  return { dp, enc, est, voc, cfg, indexer };
}

/** One voice style (F1...F5, M1...M5). */
export async function loadSupertonicStyle(ort: any, getBytes: Bytes, name: string): Promise<SupertonicStyle> {
  const s = JSON.parse(new TextDecoder().decode(await getBytes(`${SUPERTONIC_HOST}voice_styles/${name}.json`)));
  const t = (x: { dims: number[]; data: unknown[] }) => new ort.Tensor('float32', Float32Array.from((x.data as any).flat(Infinity) as number[]), x.dims);
  return { ttl: t(s.style_ttl), dp: t(s.style_dp) };
}

/** Normal random number (Box-Muller). */
const randn = () => Math.sqrt(-2 * Math.log(Math.max(1e-4, Math.random()))) * Math.cos(2 * Math.PI * Math.random());

/** Says one sentence. Gives the sound and its sample rate. */
export async function supertonicSay(ort: any, m: SupertonicModel, style: SupertonicStyle, text: string, lang: string, speed = 1): Promise<{ pcm: Float32Array; rate: number }> {
  const rate: number = m.cfg.ae.sample_rate;
  const s = prepText(text, lang);
  const ids: bigint[] = [];
  for (const ch of s) {
    const cp = ch.codePointAt(0)!;
    ids.push(BigInt(cp < m.indexer.length ? m.indexer[cp] : -1));
  }
  const n = ids.length;
  const textIds = new ort.Tensor('int64', BigInt64Array.from(ids), [1, n]);
  const textMask = new ort.Tensor('float32', new Float32Array(n).fill(1), [1, 1, n]);

  const dur = (await m.dp.run({ text_ids: textIds, style_dp: style.dp, text_mask: textMask })).duration.data[0] / (SPEED * speed);
  const textEmb = (await m.enc.run({ text_ids: textIds, style_ttl: style.ttl, text_mask: textMask })).text_emb;

  const chunk = m.cfg.ae.base_chunk_size * m.cfg.ttl.chunk_compress_factor;
  const dim = m.cfg.ttl.latent_dim * m.cfg.ttl.chunk_compress_factor;
  const len = Math.max(1, Math.ceil(Math.floor(dur * rate) / chunk));
  let xt = new Float32Array(dim * len);
  for (let i = 0; i < xt.length; i++) xt[i] = randn();
  const latentMask = new ort.Tensor('float32', new Float32Array(len).fill(1), [1, 1, len]);
  const total = new ort.Tensor('float32', Float32Array.from([STEPS]), [1]);
  for (let step = 0; step < STEPS; step++) {
    const out = await m.est.run({
      noisy_latent: new ort.Tensor('float32', xt, [1, dim, len]),
      text_emb: textEmb,
      style_ttl: style.ttl,
      latent_mask: latentMask,
      text_mask: textMask,
      current_step: new ort.Tensor('float32', Float32Array.from([step]), [1]),
      total_step: total,
    });
    xt = Float32Array.from(out.denoised_latent.data as Float32Array);
  }
  const wav = (await m.voc.run({ latent: new ort.Tensor('float32', xt, [1, dim, len]) })).wav_tts.data as Float32Array;
  return { pcm: Float32Array.from(wav.subarray(0, Math.min(wav.length, Math.floor(dur * rate)))), rate };
}
