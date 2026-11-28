import type { Vec2 } from '@/types/document';
import type { ToolId } from '@/stores/toolStore';

export interface ToolPointer {
  /** Document coordinates. */
  doc: Vec2;
  /** Workspace-relative screen coordinates. */
  screen: Vec2;
  button: number;
  shift: boolean;
  alt: boolean;
  ctrl: boolean; // ctrl or meta
  pressure: number;
  pointerType: string;
  detail: number;
  /** High-frequency intermediate samples for this move (pen/brush input). */
  coalesced?: { doc: Vec2; pressure: number }[];
}

export interface Tool {
  id: ToolId;
  label: string;
  cursor: string | ((p: ToolPointer | null) => string);
  /** Shown in the status bar while the tool is active. */
  hint: string;
  /** Tools from later phases advertise themselves so the UI can mark them. */
  comingIn?: string;
  onActivate?(): void;
  onDeactivate?(): void;
  onDown?(p: ToolPointer): void;
  onMove?(p: ToolPointer, dragging: boolean): void;
  onUp?(p: ToolPointer): void;
  onDoubleClick?(p: ToolPointer): void;
  /** Return true when the key was consumed. */
  onKeyDown?(e: KeyboardEvent): boolean;
}
