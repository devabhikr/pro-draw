import { describe, expect, it } from 'vitest';
import { copyStore, FIRST_REMINDER_MS, markCopied, needsCopy, NEXT_REMINDER_MS, remindLater } from './copyStore';

const T = 1_800_000_000_000;
const work = { createdAt: T, updatedAt: T + 1000, empty: false };

describe('saved-only-in-this-browser reminder', () => {
  it('waits a little on a new picture, then shows', () => {
    expect(needsCopy(work, undefined, T + FIRST_REMINDER_MS - 1)).toBe(false);
    expect(needsCopy(work, undefined, T + FIRST_REMINDER_MS)).toBe(true);
  });
  it('never shows on an empty page', () => {
    expect(needsCopy({ ...work, empty: true }, undefined, T + NEXT_REMINDER_MS * 9)).toBe(false);
  });
  it('after a copy, shows again only for newer changes, a day later', () => {
    const rec = { copiedAt: T + 5000 };
    expect(needsCopy(work, rec, T + NEXT_REMINDER_MS * 9)).toBe(false);
    const edited = { ...work, updatedAt: T + 6000 };
    expect(needsCopy(edited, rec, T + 7000)).toBe(false);
    expect(needsCopy(edited, rec, T + 5000 + NEXT_REMINDER_MS)).toBe(true);
  });
  it('"Later" is quiet for a day; a copy clears it', () => {
    remindLater('a', T);
    const rec = copyStore.getState().copies.a;
    expect(needsCopy(work, rec, T + NEXT_REMINDER_MS - 1)).toBe(false);
    expect(needsCopy(work, rec, T + NEXT_REMINDER_MS)).toBe(true);
    markCopied('a', T + 9000);
    expect(copyStore.getState().copies.a).toEqual({ copiedAt: T + 9000 });
  });
});
