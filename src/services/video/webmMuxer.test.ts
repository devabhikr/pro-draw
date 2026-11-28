import { describe, expect, it } from 'vitest';
import { WebmMuxer } from './webmMuxer';

const find = (hay: Uint8Array, needle: number[]) => {
  let n = 0;
  outer: for (let i = 0; i <= hay.length - needle.length; i++) {
    for (let j = 0; j < needle.length; j++) if (hay[i + j] !== needle[j]) continue outer;
    n++;
  }
  return n;
};

describe('WebM muxer', () => {
  it('writes an EBML header, track info, clusters per keyframe and cues', async () => {
    const m = new WebmMuxer({ codec: 'V_VP9', width: 1280, height: 720, fps: 30 });
    m.addFrame(new Uint8Array([1, 2, 3]), 0, true);
    m.addFrame(new Uint8Array([4, 5]), 33_333, false);
    m.addFrame(new Uint8Array([6]), 2_000_000, true);
    const bytes = new Uint8Array(await m.finalize(2033).arrayBuffer());
    expect(Array.from(bytes.slice(0, 4))).toEqual([0x1a, 0x45, 0xdf, 0xa3]);
    const text = new TextDecoder('latin1').decode(bytes);
    expect(text).toContain('webm');
    expect(text).toContain('V_VP9');
    expect(find(bytes, [0x1f, 0x43, 0xb6, 0x75])).toBe(2); // two clusters (two keyframes)
    expect(find(bytes, [0x1c, 0x53, 0xbb, 0x6b])).toBe(1); // cues
    // Second frame: SimpleBlock with track 1, relative time 33 ms, not a keyframe.
    expect(find(bytes, [0x81, 0x00, 0x21, 0x00, 4, 5])).toBe(1);
    // Keyframe flag on the first frame.
    expect(find(bytes, [0x81, 0x00, 0x00, 0x80, 1, 2, 3])).toBe(1);
  });
});
