import { useEffect, useRef, useState } from 'react';
import { useStore } from 'zustand';
import { cursorStore } from '@/stores/cursorStore';
import { TopBar } from '@/components/Toolbar/TopBar';
import { ToolOptions } from '@/components/Toolbar/ToolOptions';
import { LeftTools } from '@/components/LeftTools/LeftTools';
import { CopyReminder } from '@/components/CanvasWorkspace/CopyReminder';
import { Workspace } from '@/components/CanvasWorkspace/Workspace';
import { PropertiesPanel } from '@/components/RightPanel/PropertiesPanel';
import { LayerPanel } from '@/components/LayerPanel/LayerPanel';
import { Timeline } from '@/components/Timeline/Timeline';
import { Dialogs, Toasts } from '@/components/dialogs/Dialogs';
import { useDocument, usePrefs, useSelection, useView } from '@/stores/hooks';
import { prefsStore } from '@/stores/prefsStore';
import { toast } from '@/stores/uiStore';
import { useShortcuts } from '@/hooks/useShortcuts';
import { useIsMobile } from '@/hooks/useIsMobile';
import { Icon } from '@/components/common/Icon';
import { isImportableImage } from '@/services/importService';
import * as cmd from './commands';

function StatusBar() {
  const zoom = useView((s) => s.zoom);
  const n = useDocument((s) => Object.keys(s.doc.objects).length);
  const sel = useSelection((s) => s.objectIds.length);
  const c = useStore(cursorStore);
  const hist = useDocument((s) => s.past.length);
  const canvas = useDocument((s) => s.doc.canvas);
  return (
    <footer className="statusbar">
      <span>{c.inside ? `X ${Math.round(c.x)}  Y ${Math.round(c.y)}` : '—'}</span>
      <span>
        {canvas.width}×{canvas.height}px
      </span>
      <span>{Math.round(zoom * 100)}%</span>
      <span>
        {n} object{n === 1 ? '' : 's'}
        {sel ? ` · ${sel} selected` : ''}
      </span>
      <span>{hist} undo steps</span>
    </footer>
  );
}

/** Drag handle that resizes a panel and stores the size in preferences. */
function Splitter({ axis, prefKey, min, max, invert }: { axis: 'x' | 'y'; prefKey: 'rightPanelWidth' | 'timelineHeight'; min: number; max: number; invert?: boolean }) {
  const start = useRef<{ pos: number; size: number } | null>(null);
  return (
    <div
      className={`splitter splitter-${axis}`}
      onPointerDown={(e) => {
        (e.currentTarget as HTMLElement).setPointerCapture(e.pointerId);
        start.current = { pos: axis === 'x' ? e.clientX : e.clientY, size: prefsStore.getState()[prefKey] };
      }}
      onPointerMove={(e) => {
        if (!start.current) return;
        const d = (axis === 'x' ? e.clientX : e.clientY) - start.current.pos;
        const size = Math.min(max, Math.max(min, start.current.size + (invert ? -d : d)));
        prefsStore.getState().set({ [prefKey]: size });
      }}
      onPointerUp={() => (start.current = null)}
      onDoubleClick={() => prefsStore.getState().toggleCollapsed(prefKey)}
      title="Drag to resize · double-click to collapse"
    />
  );
}

export function App() {
  useShortcuts();
  const rightW = usePrefs((s) => s.rightPanelWidth);
  const tlH = usePrefs((s) => s.timelineHeight);
  const rightCollapsed = usePrefs((s) => !!s.collapsed.rightPanelWidth);
  const tlCollapsed = usePrefs((s) => !!s.collapsed.timelineHeight);
  const mobile = useIsMobile();
  // On phones the properties + layers panels open as a sheet over the canvas.
  const [sheetOpen, setSheetOpen] = useState(false);

  useEffect(() => {
    const onDrop = async (e: Event) => {
      const files = (e as CustomEvent<FileList>).detail;
      const f = files?.[0];
      if (!f) return;
      if (f.name.endsWith('.json') || f.type === 'application/json') {
        try {
          await cmd.importProjectText(await f.text());
          await cmd.saveNow(true);
          toast(`Opened "${f.name}"`, 'success');
        } catch (err) {
          toast(`Could not open file: ${(err as Error).message}`, 'error');
        }
      } else if (isImportableImage(f)) {
        await cmd.importImages(files);
      } else {
        toast('Unsupported file type.', 'warning');
      }
    };
    window.addEventListener('prodraw:drop', onDrop);
    return () => window.removeEventListener('prodraw:drop', onDrop);
  }, []);

  return (
    <div
      className={`app ${mobile ? 'mobile' : ''} ${mobile && sheetOpen ? 'sheet-open' : ''}`}
      style={
        mobile
          ? { gridTemplateColumns: 'minmax(0, 1fr)', gridTemplateRows: `46px 40px minmax(0, 1fr) ${tlCollapsed ? '34px' : `min(${Math.min(tlH, 170)}px, 26dvh)`} 54px` }
          : {
              gridTemplateColumns: `48px 1fr ${rightCollapsed ? 0 : rightW}px`,
              gridTemplateRows: `44px 36px 1fr ${tlCollapsed ? 34 : tlH}px 22px`,
            }
      }
    >
      <TopBar />
      <ToolOptions />
      <LeftTools />
      <main className="center">
        <Workspace />
        <CopyReminder />
        {mobile && (
          <button type="button" className="tl-mobile-toggle" onClick={() => prefsStore.getState().toggleCollapsed('timelineHeight')}>
            <Icon name={tlCollapsed ? 'up' : 'down'} size={12} /> {tlCollapsed ? 'Timeline' : 'Hide timeline'}
          </button>
        )}
      </main>
      <aside className={`right-panel ${!mobile && rightCollapsed ? 'collapsed' : ''}`}>
        {mobile ? (
          <div className="sheet-head">
            <span>Properties &amp; layers</span>
            <button type="button" className="btn" onClick={() => setSheetOpen(false)}>
              Done
            </button>
          </div>
        ) : (
          <Splitter axis="x" prefKey="rightPanelWidth" min={220} max={520} invert />
        )}
        <div className="right-scroll">
          <PropertiesPanel />
          <LayerPanel />
        </div>
      </aside>
      <section className={`bottom ${tlCollapsed ? 'collapsed' : ''}`}>
        <Splitter axis="y" prefKey="timelineHeight" min={90} max={420} invert />
        <button type="button" className="collapse-btn" title={tlCollapsed ? 'Show timeline' : 'Hide timeline'} onClick={() => prefsStore.getState().toggleCollapsed('timelineHeight')}>
          <Icon name={tlCollapsed ? 'up' : 'down'} size={12} />
        </button>
        <Timeline />
      </section>
      {mobile && (
        <button type="button" className="sheet-toggle" aria-label="Properties and layers" onClick={() => setSheetOpen((o) => !o)}>
          <Icon name="layers" size={18} /> Layers
        </button>
      )}
      <button
        type="button"
        className={`right-toggle ${rightCollapsed ? 'collapsed' : ''}`}
        style={{ right: rightCollapsed ? 0 : rightW }}
        title={rightCollapsed ? 'Show panels' : 'Hide panels'}
        onClick={() => prefsStore.getState().toggleCollapsed('rightPanelWidth')}
      >
        <Icon name={rightCollapsed ? 'chevronRight' : 'chevronRight'} size={12} style={{ transform: rightCollapsed ? 'rotate(180deg)' : undefined }} />
      </button>
      <StatusBar />
      <Dialogs />
      <Toasts />
    </div>
  );
}
