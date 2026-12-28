import { useRef } from 'react';
import { IMPORT_ACCEPT } from '@/services/importService';
import { useAllTools, useDocument, useView } from '@/stores/hooks';
import { useIsMobile } from '@/hooks/useIsMobile';
import { prefsStore } from '@/stores/prefsStore';
import { Icon } from '../common/Icon';
import { IconButton } from '../common/Fields';
import * as cmd from '@/app/commands';

function ProjectName() {
  const name = useDocument((s) => s.doc.name);
  const dirty = useDocument((s) => s.revision !== s.savedRevision);
  return (
    <div className="project-name">
      <input
        value={name}
        aria-label="Project name"
        onChange={(e) => {
          const name = e.target.value;
          cmd.liveEdit('Rename project', (d) => ({ ...d, name }));
        }}
        onKeyDown={(e) => e.key === 'Enter' && e.currentTarget.blur()}
      />
      <span className={`save-dot ${dirty ? 'dirty' : ''}`} title={dirty ? 'Unsaved changes (autosave pending)' : 'All changes saved in this browser'} />
    </div>
  );
}

export function TopBar() {
  const fileInput = useRef<HTMLInputElement>(null);
  const canUndo = useDocument((s) => s.past.length > 0);
  const canRedo = useDocument((s) => s.future.length > 0);
  const undoLabel = useDocument((s) => s.past[s.past.length - 1]?.label);
  const redoLabel = useDocument((s) => s.future[0]?.label);
  const zoom = useView((s) => s.zoom);
  const all = useAllTools();
  const mobile = useIsMobile();
  return (
    <header className="topbar">
      <div className="brand">
        <span className="logo">
          <Icon name="logo" size={18} />
        </span>
        <span className="brand-name">ProDraw Studio</span>
      </div>
      <div className="tb-group">
        <button type="button" className="btn new-btn" title="Start fresh: clear everything for a new picture (Ctrl+N)" data-testid="new-button" onClick={() => cmd.openDialog('new')}>
          <Icon name="new" size={16} /> New
        </button>
        <IconButton icon="open" title="Open project (Ctrl+O)" onClick={() => cmd.openDialog('open')} />
        <IconButton icon="save" title="Save project (Ctrl+S)" onClick={() => cmd.openDialog('save')} />
        <IconButton icon="image" title="Import image (PNG, JPG, WebP, SVG) as a reference layer" onClick={() => fileInput.current?.click()} />
        <IconButton icon="trace" title="Trace image into editable shapes" onClick={cmd.openTraceDialog} />
        <IconButton icon="outlineKey" title="Trace by outline colours: each part's outline colour sets the drawing order" onClick={cmd.openOutlineKeyDialog} />
        <IconButton icon="letters" title="Letter videos: numbers, letters and shapes become pictures" onClick={() => cmd.openDialog('letters')} />
        <input
          ref={fileInput}
          type="file"
          accept={IMPORT_ACCEPT}
          multiple
          hidden
          data-testid="import-image"
          onChange={(e) => {
            const files = e.target.files;
            if (files?.length) void cmd.importImages(Array.from(files));
            e.target.value = '';
          }}
        />
      </div>
      <div className="tb-group">
        <IconButton icon="undo" title={`Undo${undoLabel ? ` ${undoLabel}` : ''} (Ctrl+Z)`} disabled={!canUndo} onClick={cmd.undo} />
        <IconButton icon="redo" title={`Redo${redoLabel ? ` ${redoLabel}` : ''} (Ctrl+Shift+Z)`} disabled={!canRedo} onClick={cmd.redo} />
      </div>
      <div className="tb-group">
        <IconButton icon="zoomOut" title="Zoom out (−)" onClick={cmd.zoomOut} />
        <button type="button" className="zoom-readout" title="Actual size (Ctrl+1)" onClick={cmd.actualSize}>
          {Math.round(zoom * 100)}%
        </button>
        <IconButton icon="zoomIn" title="Zoom in (+)" onClick={cmd.zoomIn} />
        <IconButton icon="fit" title="Fit to screen (Ctrl+0)" onClick={cmd.fitToScreen} />
      </div>
      <ProjectName />
      <div className="tb-spacer" />
      <div className="tb-group">
        <IconButton icon="canvas" title="Canvas settings" onClick={() => cmd.openDialog('canvas')} />
        {all && !mobile && <IconButton icon="keyboard" title="Keyboard shortcuts (?)" onClick={() => cmd.openDialog('shortcuts')} />}
        {all && <IconButton icon="settings" title="Settings" onClick={() => cmd.openDialog('settings')} />}
        <button
          type="button"
          className={`btn small all-tools-btn ${all ? 'active' : ''}`}
          aria-pressed={all}
          data-testid="all-tools"
          title={all ? 'Showing every tool. Tap to hide the ones a video does not need.' : 'Some tools are hidden to keep the screen simple. Tap to show all tools.'}
          onClick={() => prefsStore.getState().set({ allTools: !all })}
        >
          <span>All tools<span className="all-tools-state">{all ? ': on' : ': off'}</span></span>
        </button>
      </div>
      <button type="button" className="btn primary export-btn" onClick={() => cmd.openDialog('export')}>
        <Icon name="export" size={16} /> Export
      </button>
    </header>
  );
}
