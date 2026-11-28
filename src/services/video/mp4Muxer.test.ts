import { describe, expect, it } from 'vitest';
import { Mp4Muxer } from './mp4Muxer';

/** Walks top-level and nested boxes: returns [type, offset, size] for every box on the given path. */
function boxes(b: Uint8Array, start = 0, end = b.length): { type: string; at: number; size: number }[] {
  const dv = new DataView(b.buffer, b.byteOffset, b.byteLength);
  const out = [];
  for (let at = start; at < end; ) {
    const size = dv.getUint32(at);
    const type = String.fromCharCode(...b.subarray(at + 4, at + 8));
    out.push({ type, at, size });
    if (size < 8) break;
    at += size;
  }
  return out;
}
const child = (b: Uint8Array, parent: { at: number; size: number }, skip = 0) => boxes(b, parent.at + 8 + skip, parent.at + parent.size);

describe('mp4 muxer', () => {
  it('writes ftyp, moov, mdat with sample tables that point at the media', async () => {
    const m = new Mp4Muxer({ width: 640, height: 360 });
    m.setDecoderConfig(new Uint8Array([1, 0x64, 0, 0x28, 0xff, 0xe1, 0, 0]));
    m.addFrame(new Uint8Array([0, 0, 0, 1, 0xaa]), 0, true);
    m.addFrame(new Uint8Array([0, 0, 0, 2, 0xbb, 0xcc]), 40000, false);
    m.addFrame(new Uint8Array([0, 0, 0, 1, 0xdd]), 80000, false);
    const b = new Uint8Array(await m.finalize(120).arrayBuffer());
    const top = boxes(b);
    expect(top.map((x) => x.type)).toEqual(['ftyp', 'moov', 'mdat']);
    expect(top[2].at + top[2].size).toBe(b.length);

    const trak = child(b, top[1]).find((x) => x.type === 'trak')!;
    const mdia = child(b, trak).find((x) => x.type === 'mdia')!;
    const minf = child(b, mdia).find((x) => x.type === 'minf')!;
    const stbl = child(b, minf).find((x) => x.type === 'stbl')!;
    const tables = Object.fromEntries(child(b, stbl).map((x) => [x.type, x]));
    expect(Object.keys(tables)).toEqual(['stsd', 'stts', 'stss', 'stsc', 'stsz', 'stco']);
    const dv = new DataView(b.buffer);
    // stco: one chunk starting right after the mdat header.
    expect(dv.getUint32(tables.stco.at + 16)).toBe(top[2].at + 8);
    expect(b[top[2].at + 8 + 4]).toBe(0xaa);
    // stsz: three samples of 5, 6, 5 bytes.
    expect([0, 1, 2].map((i) => dv.getUint32(tables.stsz.at + 20 + i * 4))).toEqual([5, 6, 5]);
    // stts: 3 samples of 3600 ticks (40 ms at 90 kHz).
    expect([dv.getUint32(tables.stts.at + 12), dv.getUint32(tables.stts.at + 16), dv.getUint32(tables.stts.at + 20)]).toEqual([1, 3, 3600]);
    // stss: only the first sample is a key frame.
    expect([dv.getUint32(tables.stss.at + 12), dv.getUint32(tables.stss.at + 16)]).toEqual([1, 1]);
    // avcC is inside the avc1 sample entry.
    const stsd = b.subarray(tables.stsd.at, tables.stsd.at + tables.stsd.size);
    expect(String.fromCharCode(...stsd.subarray(20, 24))).toBe('avc1');
    expect(String.fromCharCode(...stsd)).toContain('avcC');
  });

  it('drops frames before the first key frame and needs a decoder config', () => {
    const m = new Mp4Muxer({ width: 2, height: 2 });
    m.addFrame(new Uint8Array([1]), 0, false);
    expect(m.frameCount).toBe(0);
    m.addFrame(new Uint8Array([1]), 0, true);
    expect(() => m.finalize(40)).toThrow(/decoder configuration/);
  });
});
