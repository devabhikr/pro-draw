/**
 * Sound tracks in the MP4 and WebM muxers. With ffmpeg installed, real AAC
 * and H.264 data is muxed and the result is checked by ffprobe and decoded.
 */
import { describe, expect, it } from 'vitest';
import { execFileSync, spawnSync } from 'node:child_process';
import { mkdtempSync, readFileSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { Mp4Muxer } from './mp4Muxer';
import { WebmMuxer } from './webmMuxer';
import { aacConfig, opusHead, type EncodedAudio } from './audioTrack';

const hasFfmpeg = (() => {
  try {
    execFileSync('ffmpeg', ['-version'], { stdio: 'ignore' });
    execFileSync('ffprobe', ['-version'], { stdio: 'ignore' });
    return true;
  } catch {
    return false;
  }
})();

const fakeAudio = (codec: 'aac' | 'opus', n: number): EncodedAudio => ({
  codec,
  sampleRate: 48000,
  channels: 2,
  description: codec === 'aac' ? aacConfig(48000, 2) : opusHead(48000, 2),
  chunks: Array.from({ length: n }, (_, i) => ({ data: new Uint8Array([0xf0 + (i % 8), i & 0xff]), timeUs: i * 20000, durUs: 20000 })),
});

const find = (b: Uint8Array, s: string) => {
  const t = [...s].map((c) => c.charCodeAt(0));
  for (let i = 0; i < b.length - t.length; i++) if (t.every((v, k) => b[i + k] === v)) return i;
  return -1;
};

describe('sound in video files', () => {
  it('MP4 gets a second (sound) track after the video, cut at the video end', async () => {
    const m = new Mp4Muxer({ width: 64, height: 64 });
    m.setDecoderConfig(new Uint8Array([1, 0x64, 0, 0x28, 0xff, 0xe1, 0, 0]));
    m.addFrame(new Uint8Array([0, 0, 0, 1, 0xaa]), 0, true);
    m.setAudio(fakeAudio('opus', 100)); // 2 s of sound for a 1 s video
    const b = new Uint8Array(await m.finalize(1000).arrayBuffer());
    expect(find(b, 'soun')).toBeGreaterThan(0);
    expect(find(b, 'dOps')).toBeGreaterThan(0);
    // 50 sound samples of 2 bytes after the 5-byte video sample.
    expect(b.length - (find(b, 'mdat') + 4)).toBe(5 + 50 * 2);
  });

  it('WebM gets an Opus track and sound blocks between video blocks', async () => {
    const m = new WebmMuxer({ codec: 'V_VP9', width: 64, height: 64, fps: 10 });
    for (let i = 0; i < 10; i++) m.addFrame(new Uint8Array([i]), i * 100000, i === 0);
    m.setAudio(fakeAudio('opus', 60));
    const b = new Uint8Array(await m.finalize(1000).arrayBuffer());
    expect(find(b, 'A_OPUS')).toBeGreaterThan(0);
    expect(find(b, 'OpusHead')).toBeGreaterThan(0);
  });

  it.skipIf(!hasFfmpeg)('real H.264 + AAC MP4 plays in ffmpeg with both tracks', async () => {
    const dir = mkdtempSync(join(tmpdir(), 'mux-'));
    const q = (args: string[]) => execFileSync('ffmpeg', ['-hide_banner', '-loglevel', 'error', '-y', ...args]);
    // Video: H.264 Annex B → length-prefixed NAL units + avcC.
    q(['-f', 'lavfi', '-i', 'testsrc=size=64x64:rate=10:duration=2', '-c:v', 'libx264', '-profile:v', 'baseline', '-g', '10', '-bf', '0', '-pix_fmt', 'yuv420p', '-f', 'h264', join(dir, 'v.h264')]);
    const h = readFileSync(join(dir, 'v.h264'));
    const nals: Uint8Array[] = [];
    let i = 0;
    const starts: number[] = [];
    while (i < h.length - 3) {
      if (h[i] === 0 && h[i + 1] === 0 && (h[i + 2] === 1 || (h[i + 2] === 0 && h[i + 3] === 1))) {
        const len = h[i + 2] === 1 ? 3 : 4;
        starts.push(i + len);
        i += len;
      } else i++;
    }
    starts.forEach((s, k) => {
      let e = k + 1 < starts.length ? starts[k + 1] - 3 : h.length;
      while (e > s && h[e - 1] === 0) e--;
      nals.push(new Uint8Array(h.subarray(s, e)));
    });
    const sps = nals.find((n) => (n[0] & 31) === 7)!;
    const pps = nals.find((n) => (n[0] & 31) === 8)!;
    const avcC = new Uint8Array([1, sps[1], sps[2], sps[3], 0xff, 0xe1, sps.length >> 8, sps.length & 255, ...sps, 1, pps.length >> 8, pps.length & 255, ...pps]);
    const mux = new Mp4Muxer({ width: 64, height: 64 });
    mux.setDecoderConfig(avcC);
    let frame: Uint8Array[] = [];
    let n = 0;
    const flush = (key: boolean) => {
      const size = frame.reduce((a, x) => a + 4 + x.length, 0);
      const out = new Uint8Array(size);
      let o = 0;
      for (const x of frame) {
        new DataView(out.buffer).setUint32(o, x.length);
        out.set(x, o + 4);
        o += 4 + x.length;
      }
      mux.addFrame(out, n * 100000, key);
      n++;
      frame = [];
    };
    let key = false;
    for (const x of nals) {
      const t = x[0] & 31;
      if (t === 1 || t === 5) {
        frame.push(x);
        key = t === 5;
        flush(key);
      }
    }
    // Sound: AAC in ADTS → raw frames.
    q(['-f', 'lavfi', '-i', 'sine=frequency=440:sample_rate=48000:duration=2', '-ac', '2', '-c:a', 'aac', '-b:a', '128k', '-f', 'adts', join(dir, 'a.aac')]);
    const a = readFileSync(join(dir, 'a.aac'));
    const chunks: EncodedAudio['chunks'] = [];
    for (let p = 0; p < a.length - 7; ) {
      const len = ((a[p + 3] & 3) << 11) | (a[p + 4] << 3) | (a[p + 5] >> 5);
      const head = a[p + 1] & 1 ? 7 : 9;
      chunks.push({ data: new Uint8Array(a.subarray(p + head, p + len)), timeUs: chunks.length * (1024 / 48000) * 1e6, durUs: (1024 / 48000) * 1e6 });
      p += len;
    }
    mux.setAudio({ codec: 'aac', sampleRate: 48000, channels: 2, description: aacConfig(48000, 2), chunks });
    const file = join(dir, 'out.mp4');
    writeFileSync(file, new Uint8Array(await mux.finalize(n * 100).arrayBuffer()));
    const probe = JSON.parse(execFileSync('ffprobe', ['-v', 'error', '-show_streams', '-of', 'json', file]).toString());
    expect(probe.streams.map((s: { codec_name: string }) => s.codec_name)).toEqual(['h264', 'aac']);
    // Decodes without errors, and the sound is the loud sine (not silence).
    const r = spawnSync('ffmpeg', ['-hide_banner', '-i', file, '-af', 'volumedetect', '-f', 'null', '-']);
    const log = r.stderr.toString();
    expect(log).not.toMatch(/error/i);
    expect(Number(/mean_volume: (-?[\d.]+) dB/.exec(log)?.[1])).toBeGreaterThan(-30);
  });
});
