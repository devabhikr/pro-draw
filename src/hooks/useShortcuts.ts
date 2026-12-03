/** Global keyboard shortcuts. Ignored while typing in inputs. Tool handlers get first refusal. */
import { useEffect } from 'react';
import { toolStore } from '@/stores/toolStore';
import { prefsStore } from '@/stores/prefsStore';
import { uiStore } from '@/stores/uiStore';
import { selectionStore } from '@/stores/selectionStore';
import { getActiveTool, TOOL_ORDER } from '@/engine/tools/registry';
import { keyState } from '@/engine/tools/keyState';
import { colorOfPaint } from '@/stores/toolStore';
import { stepFrame, togglePlay } from '@/engine/animation/playback';
import * as cmd from '@/app/commands';

const isTyping = (t: EventTarget | null) => {
  const el = t as HTMLElement | null;
  if (!el) return false;
  const tag = el.tagName;
  return el.isContentEditable || tag === 'TEXTAREA' || (tag === 'INPUT' && !['checkbox', 'radio', 'range', 'color', 'button'].includes((el as HTMLInputElement).type)) || tag === 'SELECT';
};

export function useShortcuts() {
  useEffect(() => {
    const down = (e: KeyboardEvent) => {
      if (isTyping(e.target)) return;
      if (uiStore.getState().dialog) return;
      const mod = e.ctrlKey || e.metaKey;
      const k = e.key.toLowerCase();

      if (e.code === 'Space') {
        // Tap Space = play / pause. Hold Space and drag = pan (decided on key up).
        e.preventDefault();
        if (!e.repeat && !keyState.space) keyState.spacePanned = false;
        keyState.space = true;
        return;
      }
      if (getActiveTool().onKeyDown?.(e)) {
        e.preventDefault();
        return;
      }

      if (mod) {
        const handled = (() => {
          switch (k) {
            case 'z':
              if (e.shiftKey) cmd.redo();
              else cmd.undo();
              return true;
            case 'y':
              cmd.redo();
              return true;
            case 's':
              cmd.saveNow();
              return true;
            case 'o':
              cmd.openDialog('open');
              return true;
            case 'n':
              cmd.openDialog('new');
              return true;
            case 'c':
              return cmd.copySelection();
            case 'x':
              return cmd.cutSelection();
            case 'v':
              return cmd.paste();
            case 'd':
              return cmd.duplicateSelection();
            case 'a':
              cmd.selectAll();
              return true;
            case '0':
              cmd.fitToScreen();
              return true;
            case '1':
              cmd.actualSize();
              return true;
            case '=':
            case '+':
              cmd.zoomIn();
              return true;
            case '-':
              cmd.zoomOut();
              return true;
            case ']':
              cmd.zOrder(e.shiftKey ? 'front' : 'forward');
              return true;
            case '[':
              cmd.zOrder(e.shiftKey ? 'back' : 'backward');
              return true;
            case "'":
              if (e.shiftKey) prefsStore.getState().set({ snapToGrid: !prefsStore.getState().snapToGrid });
              else prefsStore.getState().set({ showGrid: !prefsStore.getState().showGrid });
              return true;
            case 'r':
              prefsStore.getState().set({ showRulers: !prefsStore.getState().showRulers });
              return true;
          }
          return false;
        })();
        if (handled) e.preventDefault();
        return;
      }

      if (e.altKey) return;
      switch (e.key) {
        case 'Delete':
        case 'Backspace':
          if (cmd.deleteSelection()) e.preventDefault();
          return;
        case 'Escape':
          if (uiStore.getState().orderPick) {
            cmd.endOrderPick();
            return;
          }
          selectionStore.getState().clear();
          uiStore.getState().setContextMenu(null);
          return;
        case '+':
        case '=':
          cmd.zoomIn();
          return;
        case '-':
        case '_':
          cmd.zoomOut();
          return;
        case '?':
          cmd.openDialog('shortcuts');
          return;
        case ',':
          stepFrame(-1);
          return;
        case '.':
          stepFrame(1);
          return;
      }
      if (k === 'x' && !e.shiftKey) {
        const t = toolStore.getState();
        toolStore.setState({
          fill: t.stroke.paint.kind === 'none' ? { kind: 'none' } : { kind: 'solid', color: colorOfPaint(t.stroke.paint) },
          stroke: { ...t.stroke, paint: t.fill.kind === 'none' ? { kind: 'none' } : { kind: 'solid', color: colorOfPaint(t.fill) } },
        });
        return;
      }
      const tool = TOOL_ORDER.find((t) => t.key.toLowerCase() === k);
      if (tool && !e.shiftKey) toolStore.getState().setActive(tool.id);
    };
    const up = (e: KeyboardEvent) => {
      if (e.code !== 'Space') return;
      const wasDown = keyState.space;
      keyState.space = false;
      if (!wasDown || keyState.spacePanned) return;
      if (isTyping(e.target) || uiStore.getState().dialog) return;
      e.preventDefault(); // stop a focused button from also being clicked
      togglePlay();
    };
    const blur = () => {
      keyState.space = false;
      keyState.spacePanned = true;
    };
    window.addEventListener('keydown', down);
    window.addEventListener('keyup', up);
    window.addEventListener('blur', blur);
    return () => {
      window.removeEventListener('keydown', down);
      window.removeEventListener('keyup', up);
      window.removeEventListener('blur', blur);
    };
  }, []);
}
