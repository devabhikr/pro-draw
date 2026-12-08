/** React bindings for the framework-agnostic stores. */
import { useStore } from 'zustand';
import { documentStore, type DocumentState } from './documentStore';
import { selectionStore, type SelectionState } from './selectionStore';
import { viewStore, type ViewState } from './viewStore';
import { toolStore, type ToolState } from './toolStore';
import { prefsStore, type PrefsState } from './prefsStore';
import { uiStore, type UiState } from './uiStore';
import { animationStore, type AnimationState } from './animationStore';

export const useDocument = <T,>(sel: (s: DocumentState) => T) => useStore(documentStore, sel);
export const useSelection = <T,>(sel: (s: SelectionState) => T) => useStore(selectionStore, sel);
export const useView = <T,>(sel: (s: ViewState) => T) => useStore(viewStore, sel);
export const useTool = <T,>(sel: (s: ToolState) => T) => useStore(toolStore, sel);
export const usePrefs = <T,>(sel: (s: PrefsState) => T) => useStore(prefsStore, sel);
export const useUi = <T,>(sel: (s: UiState) => T) => useStore(uiStore, sel);
export const useAnimation = <T,>(sel: (s: AnimationState) => T) => useStore(animationStore, sel);

/** "Show all tools" switch: false hides the buttons a draw-and-colour video does not need. */
export const useAllTools = () => useStore(prefsStore, (s) => s.allTools);
