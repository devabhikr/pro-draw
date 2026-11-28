import { useEffect } from 'react';
import { useSelection, useUi } from '@/stores/hooks';
import { uiStore } from '@/stores/uiStore';
import { toolStore } from '@/stores/toolStore';
import * as cmd from '@/app/commands';

interface Item {
  label: string;
  shortcut?: string;
  action: () => void;
  disabled?: boolean;
}

export function ContextMenu() {
  const menu = useUi((s) => s.contextMenu);
  const hasSel = useSelection((s) => s.objectIds.length > 0);
  useEffect(() => {
    if (!menu) return;
    const close = (e: Event) => {
      if (!(e.target as HTMLElement).closest?.('.context-menu')) uiStore.getState().setContextMenu(null);
    };
    const esc = (e: KeyboardEvent) => e.key === 'Escape' && uiStore.getState().setContextMenu(null);
    window.addEventListener('pointerdown', close, true);
    window.addEventListener('keydown', esc);
    return () => {
      window.removeEventListener('pointerdown', close, true);
      window.removeEventListener('keydown', esc);
    };
  }, [menu]);
  if (!menu) return null;

  const groups: Item[][] = hasSel
    ? [
        [
          { label: 'Edit nodes', action: () => toolStore.getState().setActive('node') },
          { label: 'Cut', shortcut: 'Ctrl+X', action: cmd.cutSelection },
          { label: 'Copy', shortcut: 'Ctrl+C', action: cmd.copySelection },
          { label: 'Paste', shortcut: 'Ctrl+V', action: cmd.paste },
          { label: 'Duplicate', shortcut: 'Ctrl+D', action: cmd.duplicateSelection },
          { label: 'Delete', shortcut: 'Del', action: cmd.deleteSelection },
        ],
        [
          { label: 'Bring to front', shortcut: 'Ctrl+Shift+]', action: () => cmd.zOrder('front') },
          { label: 'Bring forward', shortcut: 'Ctrl+]', action: () => cmd.zOrder('forward') },
          { label: 'Send backward', shortcut: 'Ctrl+[', action: () => cmd.zOrder('backward') },
          { label: 'Send to back', shortcut: 'Ctrl+Shift+[', action: () => cmd.zOrder('back') },
        ],
        [
          { label: 'Close path', action: cmd.closeSelectedPaths },
          { label: 'Smooth path', action: cmd.smoothSelectedPaths },
          { label: 'Simplify path', action: () => cmd.simplifySelectedPaths(40) },
          { label: 'Move to active layer', action: cmd.moveSelectionToActiveLayer },
        ],
      ]
    : [
        [
          { label: 'Paste', shortcut: 'Ctrl+V', action: cmd.paste },
          { label: 'Select all', shortcut: 'Ctrl+A', action: cmd.selectAll },
        ],
        [
          { label: 'Fit to screen', shortcut: 'Ctrl+0', action: cmd.fitToScreen },
          { label: 'Actual size', shortcut: 'Ctrl+1', action: cmd.actualSize },
          { label: 'Canvas settings…', action: () => cmd.openDialog('canvas') },
        ],
      ];

  return (
    <div className="context-menu" style={{ left: menu.screen.x, top: menu.screen.y }} onPointerDown={(e) => e.stopPropagation()} role="menu">
      {groups.map((g, gi) => (
        <div key={gi} className="menu-group">
          {g.map((it) => (
            <button
              key={it.label}
              type="button"
              role="menuitem"
              disabled={it.disabled}
              onClick={() => {
                uiStore.getState().setContextMenu(null);
                it.action();
              }}
            >
              <span>{it.label}</span>
              {it.shortcut && <kbd>{it.shortcut}</kbd>}
            </button>
          ))}
        </div>
      ))}
    </div>
  );
}
