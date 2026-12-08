/** Application preferences persisted to localStorage. */
import { createStore } from 'zustand/vanilla';

export interface Prefs {
  showGrid: boolean;
  gridSize: number;
  snapToGrid: boolean;
  showRulers: boolean;
  autosave: boolean;
  rightPanelWidth: number;
  timelineHeight: number;
  collapsed: Record<string, boolean>;
  /**
   * Show every tool and button. Off by default: buttons that a draw-and-colour
   * video does not need (painting tools, rulers, keyframes…) are hidden.
   */
  allTools: boolean;
}

const KEY = 'prodraw.prefs.v1';

const defaults: Prefs = {
  showGrid: false,
  gridSize: 20,
  snapToGrid: false,
  showRulers: true,
  autosave: true,
  rightPanelWidth: 280,
  timelineHeight: 150,
  collapsed: {},
  allTools: false,
};

function load(): Prefs {
  try {
    const raw = localStorage.getItem(KEY);
    if (raw) return { ...defaults, ...JSON.parse(raw) };
  } catch {
    /* storage unavailable or corrupted: fall back to defaults */
  }
  return defaults;
}

export interface PrefsState extends Prefs {
  set(patch: Partial<Prefs>): void;
  toggleCollapsed(key: string): void;
}

export const prefsStore = createStore<PrefsState>((set, get) => ({
  ...(typeof localStorage !== 'undefined' ? load() : defaults),
  set(patch) {
    set(patch);
    persist();
  },
  toggleCollapsed(key) {
    set({ collapsed: { ...get().collapsed, [key]: !get().collapsed[key] } });
    persist();
  },
}));

let t: ReturnType<typeof setTimeout> | undefined;
function persist() {
  clearTimeout(t);
  t = setTimeout(() => {
    try {
      const { set: _s, toggleCollapsed: _t, ...data } = prefsStore.getState();
      localStorage.setItem(KEY, JSON.stringify(data));
    } catch {
      /* ignore quota / privacy-mode errors */
    }
  }, 200);
}

/** True when every tool is shown ("Show all tools" is on). */
export const allToolsOn = () => prefsStore.getState().allTools;
