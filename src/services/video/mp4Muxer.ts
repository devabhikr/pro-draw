/**
 * Minimal MP4 (ISO BMFF) muxer for one H.264 video track, made for WebCodecs
 * output in "avc" format (length-prefixed NAL units + avcC description).
 *
 * Layout: ftyp, moov (written before the media so the file plays while it
 * downloads), mdat. All samples go in one chunk. No dependencies; everything
 * is buffered in memory, like the WebM muxer.
 */

type Bytes = Uint8Array;

const TIMESCALE = 90000;
const MOVIE_TIMESCALE = 1000;

function concat(parts: Bytes[]): Bytes {
  let n = 0;
  for (const p of parts) n += p.length;
  const out = new Uint8Array(n);
  let o = 0;
  for (const p of parts) {
    out.set(p, o);
    o += p.length;
  }
  return out;
}

const u8 = (...v: number[]) => Uint8Array.from(v);
const u16 = (v: number) => u8((v >>> 8) & 0xff, v & 0xff);
const u32 = (v: number) => u8((v >>> 24) & 0xff, (v >>> 16) & 0xff, (v >>> 8) & 0xff, v & 0xff);
const ascii = (s: string) => Uint8Array.from([...s].map((c) => c.charCodeAt(0)));
const zeros = (n: number) => new Uint8Array(n);

function box(type: string, ...content: Bytes[]): Bytes {
  const body = concat(content);
  return concat([u32(8 + body.length), ascii(type), body]);
}

/** Full box: version + 24-bit flags before the content. */
const fullBox = (type: string, version: number, flags: number, ...content: Bytes[]) => box(type, u8(version, (flags >> 16) & 0xff, (flags >> 8) & 0xff, flags & 0xff), ...content);

/** Unity transformation matrix. */
const MATRIX = concat([u32(0x00010000), u32(0), u32(0), u32(0), u32(0x00010000), u32(0), u32(0), u32(0), u32(0x40000000)]);

export interface Mp4Options {
  width: number;
  height: number;
}

interface Sample {
  size: number;
  /** Microseconds. */
  time: number;
  key: boolean;
}

export class Mp4Muxer {
  private samples: Sample[] = [];
  private data: Bytes[] = [];
  private avcC: Bytes | null = null;

  constructor(private opts: Mp4Options) {}

  get frameCount() {
    return this.samples.length;
  }

  /** The avcC record from the encoder (`metadata.decoderConfig.description`). */
  setDecoderConfig(description: AllowSharedBufferSource) {
    const b = description instanceof ArrayBuffer ? new Uint8Array(description) : ArrayBuffer.isView(description) ? new Uint8Array(description.buffer, description.byteOffset, description.byteLength) : new Uint8Array(description as ArrayBuffer);
    this.avcC = b.slice();
  }

  /** One encoded frame (length-prefixed NAL units), timestamp in microseconds, in decode order. */
  addFrame(data: Bytes, timeUs: number, key: boolean) {
    if (!this.samples.length && !key) return; // a file must start on a key frame
    this.samples.push({ size: data.length, time: timeUs, key });
    this.data.push(data);
  }

  /** Builds the file. `durationMs` is the full length, so the last frame lasts until the end. */
  finalize(durationMs: number): Blob {
    if (!this.avcC) throw new Error('The H.264 encoder gave no decoder configuration.');
    if (!this.samples.length) throw new Error('No frames to write.');
    const ftyp = box('ftyp', ascii('isom'), u32(0x200), ascii('isom'), ascii('iso2'), ascii('avc1'), ascii('mp41'));
    // moov size does not depend on the chunk offset value, so build it once to measure.
    const probe = this.moov(durationMs, 0);
    const mdatOffset = ftyp.length + probe.length + 8;
    const moov = this.moov(durationMs, mdatOffset);
    const mediaSize = this.data.reduce((n, d) => n + d.length, 0);
    const mdatHeader = concat([u32(8 + mediaSize), ascii('mdat')]);
    return new Blob([ftyp, moov, mdatHeader, ...this.data] as BlobPart[], { type: 'video/mp4' });
  }

  private moov(durationMs: number, chunkOffset: number): Bytes {
    const { width, height } = this.opts;
    const total = Math.round((durationMs / 1000) * TIMESCALE);
    const movieDuration = Math.round(durationMs * (MOVIE_TIMESCALE / 1000));
    const ticks = this.samples.map((s) => Math.round((s.time / 1e6) * TIMESCALE));

    // Sample durations, run-length encoded.
    const stts: [number, number][] = [];
    for (let i = 0; i < ticks.length; i++) {
      const next = i + 1 < ticks.length ? ticks[i + 1] : Math.max(total, ticks[i] + 1);
      const d = Math.max(1, next - ticks[i]);
      const last = stts[stts.length - 1];
      if (last && last[1] === d) last[0]++;
      else stts.push([1, d]);
    }
    const keys = this.samples.flatMap((s, i) => (s.key ? [i + 1] : []));

    const mvhd = fullBox('mvhd', 0, 0, u32(0), u32(0), u32(MOVIE_TIMESCALE), u32(movieDuration), u32(0x00010000), u16(0x0100), zeros(10), MATRIX, zeros(24), u32(2));
    const tkhd = fullBox('tkhd', 0, 3, u32(0), u32(0), u32(1), u32(0), u32(movieDuration), zeros(8), u16(0), u16(0), u16(0), u16(0), MATRIX, u32(width << 16), u32(height << 16));
    const mdhd = fullBox('mdhd', 0, 0, u32(0), u32(0), u32(TIMESCALE), u32(total), u16(0x55c4), u16(0));
    const hdlr = fullBox('hdlr', 0, 0, u32(0), ascii('vide'), zeros(12), ascii('VideoHandler'), u8(0));
    const vmhd = fullBox('vmhd', 0, 1, u16(0), zeros(6));
    const dinf = box('dinf', fullBox('dref', 0, 0, u32(1), fullBox('url ', 0, 1)));
    const avc1 = box(
      'avc1',
      zeros(6),
      u16(1),
      zeros(16),
      u16(width),
      u16(height),
      u32(0x00480000),
      u32(0x00480000),
      u32(0),
      u16(1),
      zeros(32),
      u16(0x0018),
      u16(0xffff),
      box('avcC', this.avcC!),
    );
    const stsd = fullBox('stsd', 0, 0, u32(1), avc1);
    const sttsBox = fullBox('stts', 0, 0, u32(stts.length), ...stts.map(([n, d]) => concat([u32(n), u32(d)])));
    const stss = fullBox('stss', 0, 0, u32(keys.length), ...keys.map(u32));
    const stsc = fullBox('stsc', 0, 0, u32(1), u32(1), u32(this.samples.length), u32(1));
    const stsz = fullBox('stsz', 0, 0, u32(0), u32(this.samples.length), ...this.samples.map((s) => u32(s.size)));
    const stco = fullBox('stco', 0, 0, u32(1), u32(chunkOffset));
    const stbl = box('stbl', stsd, sttsBox, stss, stsc, stsz, stco);
    const minf = box('minf', vmhd, dinf, stbl);
    const mdia = box('mdia', mdhd, hdlr, minf);
    const trak = box('trak', tkhd, mdia);
    return box('moov', mvhd, trak);
  }
}
