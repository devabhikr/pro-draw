/**
 * Minimal WebM (Matroska) muxer for one video track and an optional Opus
 * sound track, written for exact frame timing with WebCodecs. Produces: EBML
 * header, Segment { Info, Tracks, Clusters of SimpleBlocks, Cues }. No
 * dependencies; everything is buffered in memory (fine for the video lengths
 * this editor produces).
 */
import type { EncodedAudio } from './audioTrack';

type Bytes = Uint8Array;

const concat = (parts: Bytes[]): Bytes => {
  let n = 0;
  for (const p of parts) n += p.length;
  const out = new Uint8Array(n);
  let o = 0;
  for (const p of parts) {
    out.set(p, o);
    o += p.length;
  }
  return out;
};

function idBytes(id: number): Bytes {
  const b: number[] = [];
  let v = id;
  while (v > 0) {
    b.unshift(v & 0xff);
    v = Math.floor(v / 256);
  }
  return Uint8Array.from(b);
}

/** Element size as an 8-byte EBML variable-length integer. */
function size8(n: number): Bytes {
  const b = new Uint8Array(8);
  b[0] = 0x01;
  let v = n;
  for (let i = 7; i >= 1; i--) {
    b[i] = v & 0xff;
    v = Math.floor(v / 256);
  }
  return b;
}

function uintBytes(v: number): Bytes {
  const b: number[] = [];
  let x = Math.max(0, Math.floor(v));
  do {
    b.unshift(x & 0xff);
    x = Math.floor(x / 256);
  } while (x > 0);
  return Uint8Array.from(b);
}

const el = (id: number, data: Bytes): Bytes => concat([idBytes(id), size8(data.length), data]);
const master = (id: number, children: Bytes[]) => el(id, concat(children));
const uint = (id: number, v: number) => el(id, uintBytes(v));
const str = (id: number, s: string) => el(id, new TextEncoder().encode(s));
const float = (id: number, v: number) => {
  const b = new Uint8Array(8);
  new DataView(b.buffer).setFloat64(0, v);
  return el(id, b);
};

const ID = {
  EBML: 0x1a45dfa3,
  EBMLVersion: 0x4286,
  EBMLReadVersion: 0x42f7,
  EBMLMaxIDLength: 0x42f2,
  EBMLMaxSizeLength: 0x42f3,
  DocType: 0x4282,
  DocTypeVersion: 0x4287,
  DocTypeReadVersion: 0x4285,
  Segment: 0x18538067,
  Info: 0x1549a966,
  TimecodeScale: 0x2ad7b1,
  MuxingApp: 0x4d80,
  WritingApp: 0x5741,
  Duration: 0x4489,
  Tracks: 0x1654ae6b,
  TrackEntry: 0xae,
  TrackNumber: 0xd7,
  TrackUID: 0x73c5,
  FlagLacing: 0x9c,
  CodecID: 0x86,
  TrackType: 0x83,
  DefaultDuration: 0x23e383,
  Video: 0xe0,
  PixelWidth: 0xb0,
  PixelHeight: 0xba,
  Cluster: 0x1f43b675,
  Timecode: 0xe7,
  SimpleBlock: 0xa3,
  Cues: 0x1c53bb6b,
  CuePoint: 0xbb,
  CueTime: 0xb3,
  CueTrackPositions: 0xb7,
  CueTrack: 0xf7,
  CueClusterPosition: 0xf1,
  CodecPrivate: 0x63a2,
  CodecDelay: 0x56aa,
  SeekPreRoll: 0x56bb,
  Audio: 0xe1,
  SamplingFrequency: 0xb5,
  Channels: 0x9f,
} as const;

export interface MuxerOptions {
  codec: 'V_VP9' | 'V_VP8';
  width: number;
  height: number;
  fps: number;
}

interface Frame {
  data: Bytes;
  /** Milliseconds. */
  time: number;
  key: boolean;
  /** 1 = video, 2 = sound. */
  track?: 1 | 2;
}

export class WebmMuxer {
  private frames: Frame[] = [];
  private audio: EncodedAudio | null = null;
  constructor(private opts: MuxerOptions) {}

  /** Adds the Opus sound track (all of it at once). */
  setAudio(a: EncodedAudio) {
    if (a.codec !== 'opus') throw new Error('WebM sound must be Opus.');
    this.audio = a;
  }

  private audioEntry(a: EncodedAudio): Bytes {
    const d = a.description;
    const isHead = d.length >= 19 && String.fromCharCode(...d.subarray(0, 8)) === 'OpusHead';
    const preSkip = isHead ? new DataView(d.buffer, d.byteOffset, d.byteLength).getUint16(10, true) : 312;
    return master(ID.TrackEntry, [
      uint(ID.TrackNumber, 2),
      uint(ID.TrackUID, 2),
      uint(ID.FlagLacing, 0),
      str(ID.CodecID, 'A_OPUS'),
      uint(ID.TrackType, 2),
      ...(isHead ? [el(ID.CodecPrivate, d)] : []),
      uint(ID.CodecDelay, Math.round((preSkip / 48000) * 1e9)),
      uint(ID.SeekPreRoll, 80_000_000),
      master(ID.Audio, [float(ID.SamplingFrequency, a.sampleRate), uint(ID.Channels, a.channels)]),
    ]);
  }

  /** Adds an encoded frame. `timeUs` is the presentation time in microseconds. */
  addFrame(data: Bytes, timeUs: number, key: boolean) {
    this.frames.push({ data, time: Math.round(timeUs / 1000), key });
  }

  get frameCount() {
    return this.frames.length;
  }

  finalize(durationMs: number): Blob {
    const { codec, width, height, fps } = this.opts;
    const header = master(ID.EBML, [
      uint(ID.EBMLVersion, 1),
      uint(ID.EBMLReadVersion, 1),
      uint(ID.EBMLMaxIDLength, 4),
      uint(ID.EBMLMaxSizeLength, 8),
      str(ID.DocType, 'webm'),
      uint(ID.DocTypeVersion, 4),
      uint(ID.DocTypeReadVersion, 2),
    ]);
    const info = master(ID.Info, [uint(ID.TimecodeScale, 1_000_000), str(ID.MuxingApp, 'ProDraw'), str(ID.WritingApp, 'ProDraw Studio'), float(ID.Duration, durationMs)]);
    const tracks = master(ID.Tracks, [
      master(ID.TrackEntry, [
        uint(ID.TrackNumber, 1),
        uint(ID.TrackUID, 1),
        uint(ID.FlagLacing, 0),
        str(ID.CodecID, codec),
        uint(ID.TrackType, 1),
        uint(ID.DefaultDuration, Math.round(1e9 / fps)),
        master(ID.Video, [uint(ID.PixelWidth, width), uint(ID.PixelHeight, height)]),
      ]),
      ...(this.audio ? [this.audioEntry(this.audio)] : []),
    ]);
    // Video and sound blocks in time order (video first at equal times), sound cut at the video end.
    const audioFrames: Frame[] = (this.audio?.chunks ?? []).filter((c) => c.timeUs / 1000 < durationMs).map((c) => ({ data: c.data, time: Math.round(c.timeUs / 1000), key: true, track: 2 }));
    const frames = audioFrames.length ? [...this.frames, ...audioFrames].sort((a, b) => a.time - b.time || (a.track ?? 1) - (b.track ?? 1)) : this.frames;
    const isVideoKey = (f: Frame) => f.key && (f.track ?? 1) === 1;
    // Clusters start at every keyframe (and at least every 30 s so block offsets fit in int16).
    const clusters: Bytes[] = [];
    const cues: { time: number; offset: number }[] = [];
    let offset = info.length + tracks.length;
    let i = 0;
    while (i < frames.length) {
      const start = frames[i].time;
      const blocks: Bytes[] = [uint(ID.Timecode, start)];
      let j = i;
      while (j < frames.length && (j === i || (!isVideoKey(frames[j]) && frames[j].time - start < 30000))) {
        const f = frames[j];
        const head = new Uint8Array(4);
        head[0] = 0x80 | (f.track ?? 1); // track number as a 1-byte vint
        new DataView(head.buffer).setInt16(1, f.time - start);
        head[3] = f.key ? 0x80 : 0x00;
        blocks.push(el(ID.SimpleBlock, concat([head, f.data])));
        j++;
      }
      const cluster = master(ID.Cluster, blocks);
      if (isVideoKey(frames[i])) cues.push({ time: start, offset });
      clusters.push(cluster);
      offset += cluster.length;
      i = j;
    }
    const cueEl = master(
      ID.Cues,
      cues.map((c) => master(ID.CuePoint, [uint(ID.CueTime, c.time), master(ID.CueTrackPositions, [uint(ID.CueTrack, 1), uint(ID.CueClusterPosition, c.offset)])])),
    );
    const segment = master(ID.Segment, [info, tracks, ...clusters, cueEl]);
    return new Blob([header, segment], { type: 'video/webm' });
  }
}
