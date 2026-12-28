/** The letter video that is open in the studio, with undo. Every set keeps its own changes in this browser. */
import { createStore } from 'zustand/vanilla';
import type { LetterVideo, SetId, VoiceClip } from '@/engine/letters/types';
import { newVideo, parseVideo, withLine, type LineRef } from '@/engine/letters/video';
import { getAsset, putAsset } from '@/services/storageService';
import { toast } from './uiStore';

const UNDO_STEPS = 60;
/** Changes of the same thing this close together (typing, a slider) are one undo step. */
const SAME_STEP_MS = 1200;
const SAVE_AFTER_MS = 600;

export interface LettersState {
  video: LetterVideo;
  past: LetterVideo[];
  /** The picture that is being changed. */
  selected: string | null;
  loading: boolean;
  open(set: SetId): Promise<void>;
  /** One change. `what` names it, so quick repeats become one undo step. */
  change(what: string, fn: (v: LetterVideo) => LetterVideo): void;
  /** Keeps a made voice (no undo step: the words did not change). */
  keepClip(ref: LineRef, clip: VoiceClip & { key: string }): void;
  undo(): void;
  select(key: string | null): void;
  /** Replaces everything (a file, or a fresh start); can be undone. */
  replace(video: LetterVideo): void;
}

const keyOf = (set: SetId) => `letters:${set}`;
let timer: ReturnType<typeof setTimeout> | undefined;
let last = { what: '', at: 0 };

function save(video: LetterVideo) {
  clearTimeout(timer);
  timer = undefined;
  putAsset(keyOf(video.set), new Blob([JSON.stringify(video)], { type: 'application/json' })).catch(() => toast('Your letter video could not be saved in this browser. Use "Save file".', 'error'));
}
function saveSoon(video: LetterVideo) {
  clearTimeout(timer);
  timer = setTimeout(() => save(video), SAVE_AFTER_MS);
}

const first = newVideo('numbers');

export const lettersStore = createStore<LettersState>((set, get) => ({
  video: first,
  past: [],
  selected: first.items[0].key,
  loading: false,

  async open(id) {
    // What was just changed is kept before the other set opens.
    if (timer) save(get().video);
    set({ loading: true });
    let video = newVideo(id);
    try {
      const saved = await getAsset(keyOf(id));
      if (saved) video = parseVideo(await saved.text());
    } catch {
      toast('The saved letter video could not be read, so a new one is open.', 'warning');
    }
    last = { what: '', at: 0 };
    set({ video, past: [], selected: video.items[0]?.key ?? null, loading: false });
  },

  change(what, fn) {
    const { video, past } = get();
    const next = fn(video);
    if (next === video) return;
    const now = Date.now();
    const same = what === last.what && now - last.at < SAME_STEP_MS;
    last = { what, at: now };
    set({ video: next, past: same ? past : [...past.slice(-UNDO_STEPS + 1), video] });
    saveSoon(next);
  },

  keepClip(ref, clip) {
    const { video } = get();
    const item = ref.item && video.items.find((i) => i.key === ref.item!.key);
    if (ref.item && !item) return;
    const now = (ref.item ? { item, line: ref.line } : ref) as LineRef;
    const line = now.item ? now.item.lines[now.line] : video.lines[now.line];
    if (!line) return;
    const next = withLine(video, now, { ...line, made: clip });
    set({ video: next });
    saveSoon(next);
  },

  undo() {
    const { past, selected } = get();
    const video = past[past.length - 1];
    if (!video) return;
    last = { what: '', at: 0 };
    set({ video, past: past.slice(0, -1), selected: video.items.some((i) => i.key === selected) ? selected : (video.items[0]?.key ?? null) });
    saveSoon(video);
  },

  select(selected) {
    set({ selected });
  },

  replace(video) {
    const { video: old, past } = get();
    last = { what: '', at: 0 };
    // A file of another set: the open set keeps what it had.
    if (old.set !== video.set) save(old);
    set({ video, past: old.set === video.set ? [...past.slice(-UNDO_STEPS + 1), old] : [], selected: video.items[0]?.key ?? null });
    saveSoon(video);
  },
}));
