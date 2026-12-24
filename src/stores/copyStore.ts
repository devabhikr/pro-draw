/**
 * Remembers when each project was last saved as a file. The browser's own
 * storage can be cleared at any time, so work without a file copy is at risk.
 */
import { createStore } from 'zustand/vanilla';

export interface CopyRecord {
  /** When a copy was last saved to (or opened from) a file. */
  copiedAt?: number;
  /** "Later" was tapped: stay quiet until this time. */
  quietUntil?: number;
}

const KEY = 'prodraw.copies.v1';
const DAY = 24 * 60 * 60 * 1000;
/** A brand-new picture is left alone this long before the reminder shows. */
export const FIRST_REMINDER_MS = 10 * 60 * 1000;
/** After a copy, newer changes are left alone this long. */
export const NEXT_REMINDER_MS = DAY;

/** True when the "saved only in this browser" reminder should show for this project. */
export function needsCopy(p: { createdAt: number; updatedAt: number; empty: boolean }, rec: CopyRecord | undefined, now: number): boolean {
  if (p.empty || (rec?.quietUntil ?? 0) > now) return false;
  if (!rec?.copiedAt) return now - p.createdAt >= FIRST_REMINDER_MS;
  return p.updatedAt > rec.copiedAt && now - rec.copiedAt >= NEXT_REMINDER_MS;
}

function load(): Record<string, CopyRecord> {
  try {
    const v = JSON.parse(localStorage.getItem(KEY) ?? '{}');
    return v && typeof v === 'object' ? v : {};
  } catch {
    return {};
  }
}

export const copyStore = createStore<{ copies: Record<string, CopyRecord> }>(() => ({ copies: load() }));

function put(id: string, rec: CopyRecord) {
  const copies = { ...copyStore.getState().copies, [id]: rec };
  copyStore.setState({ copies });
  try {
    localStorage.setItem(KEY, JSON.stringify(copies));
  } catch {
    /* storage unavailable: remembered until the page closes */
  }
}

export const markCopied = (id: string, at = Date.now()) => put(id, { copiedAt: at });
export const remindLater = (id: string, now = Date.now()) => put(id, { ...copyStore.getState().copies[id], quietUntil: now + DAY });
