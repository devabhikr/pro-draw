import { lazy, Suspense, useEffect, useRef, useState, type PointerEvent as RPointerEvent, type ReactNode } from 'react';
import { useAllTools, useDocument, usePrefs, useUi } from '@/stores/hooks';
import { uiStore } from '@/stores/uiStore';
import { toast } from '@/stores/uiStore';
import { documentStore } from '@/stores/documentStore';
import { prefsStore } from '@/stores/prefsStore';
import * as storage from '@/services/storageService';
import { downloadBlob, exportImage, safeFileName, type ImageFormat } from '@/services/exportService';
import { Icon } from '../common/Icon';
import { ColorField, NumberField, Select } from '../common/Fields';
import * as cmd from '@/app/commands';
import { IMPORT_ACCEPT } from '@/services/importService';
import { TOOL_ORDER, TOOLS } from '@/engine/tools/registry';
import { TraceDialog } from './TraceDialog';
import { OutlineKeyDialog } from './OutlineKeyDialog';
import { TextDialog } from './TextDialog';
import { AiDialog } from './AiDialog';
import { AudioDialog } from './AudioDialog';
import { ThemeDialog } from './ThemeDialog';
import { StoryDialog } from './StoryDialog';
import { RealBrushDialog } from './RealBrushDialog';
import { PainterDialog } from './PainterDialog';
import { StyleDialog, StylePicker, TemplatePicker } from './StyleDialog';
import { TalkDialog } from './TalkDialog';
import { StickerDialog } from './StickerDialog';
import { SaveDialog } from './SaveDialog';
import { lastStyle, rememberStyle } from '@/engine/theme/style';
import { lastTemplate, rememberTemplate, templateInfo, type TemplateId } from '@/engine/theme/templates';
import type { VideoStyle } from '@/types/document';
import { audibleClips } from '@/engine/audio/audioMix';
import { canExportMp4, ExportCancelled, exportVideo, outputSize, type ExportProgress, type VideoContainer, type VideoSettings } from '@/services/video/videoExport';

export const closeDialog = () => uiStore.getState().openDialog(null);

/** Letter videos are a big part of their own: they load when they are opened. */
const LettersStudio = lazy(() => import('../letters/LettersStudio').then((m) => ({ default: m.LettersStudio })));

/**
 * Every popup box. Drag it by its title bar to move it, so the canvas behind
 * stays in sight while you change things. "See through" lets you see (and use)
 * the page under the box; "Small" folds the box down to its title bar.
 */
export function Dialog({ title, children, footer, wide }: { title: string; children: ReactNode; footer?: ReactNode; wide?: boolean }) {
  const [pos, setPos] = useState<{ x: number; y: number } | null>(null);
  const [small, setSmall] = useState(false);
  const [clear, setClear] = useState(false);
  const box = useRef<HTMLDivElement>(null);
  const drag = useRef<{ id: number; dx: number; dy: number } | null>(null);
  useEffect(() => {
    const k = (e: KeyboardEvent) => e.key === 'Escape' && closeDialog();
    window.addEventListener('keydown', k);
    return () => window.removeEventListener('keydown', k);
  }, []);
  /** Keep the title bar and its buttons on screen; the left half may slide off. */
  const keepIn = (x: number, y: number) => {
    const w = box.current?.offsetWidth ?? 300;
    return {
      x: Math.max(Math.min(x, window.innerWidth - w), -w / 2),
      y: Math.min(Math.max(y, 0), window.innerHeight - 44),
    };
  };
  const onDown = (e: RPointerEvent<HTMLElement>) => {
    if (e.button !== 0 || (e.target as HTMLElement).closest('button')) return;
    const r = box.current!.getBoundingClientRect();
    drag.current = { id: e.pointerId, dx: e.clientX - r.left, dy: e.clientY - r.top };
    e.currentTarget.setPointerCapture(e.pointerId);
    e.preventDefault();
  };
  const onMove = (e: RPointerEvent<HTMLElement>) => {
    const d = drag.current;
    if (!d || d.id !== e.pointerId) return;
    setPos(keepIn(e.clientX - d.dx, e.clientY - d.dy));
  };
  const onUp = (e: RPointerEvent<HTMLElement>) => {
    if (drag.current?.id === e.pointerId) drag.current = null;
  };
  const moved = pos !== null;
  const open = !(moved || clear || small);
  return (
    <div
      className={`modal-backdrop ${open ? '' : 'see-through'}`}
      onPointerDown={(e) => open && e.target === e.currentTarget && closeDialog()}
    >
      <div
        ref={box}
        className={`modal ${wide ? 'wide' : ''} ${moved ? 'moved' : ''} ${small ? 'small' : ''}`}
        style={pos ? { left: pos.x, top: pos.y } : undefined}
        role="dialog"
        aria-modal={open}
        aria-label={title}
      >
        <header
          className="modal-drag"
          title="Drag to move"
          data-testid="dialog-drag"
          onPointerDown={onDown}
          onPointerMove={onMove}
          onPointerUp={onUp}
          onPointerCancel={onUp}
          onDoubleClick={() => setPos(null)}
        >
          <h2>
            <span className="drag-dots" aria-hidden>
              ⠿
            </span>
            {title}
          </h2>
          <div className="modal-tools">
            <button
              type="button"
              className={`btn small ${clear ? 'active' : ''}`}
              data-testid="dialog-see-through"
              onClick={() => setClear((c) => !c)}
              title="See and use the page behind this box"
            >
              See through
            </button>
            <button type="button" className="btn small" data-testid="dialog-small" onClick={() => setSmall((v) => !v)} title={small ? 'Open the box again' : 'Fold the box down to its title'}>
              {small ? 'Open' : 'Small'}
            </button>
            <button type="button" className="icon-btn" onClick={closeDialog} aria-label="Close">
              <Icon name="close" size={16} />
            </button>
          </div>
        </header>
        {!small && <div className="modal-body">{children}</div>}
        {!small && footer && <footer>{footer}</footer>}
      </div>
    </div>
  );
}

const PRESETS = [
  { label: 'YouTube 1080p (1920×1080)', w: 1920, h: 1080 },
  { label: 'YouTube 4K (3840×2160)', w: 3840, h: 2160 },
  { label: 'HD 720p (1280×720)', w: 1280, h: 720 },
  { label: 'Square post (1080×1080)', w: 1080, h: 1080 },
  { label: 'Shorts / vertical (1080×1920)', w: 1080, h: 1920 },
  { label: 'A4 portrait @150dpi (1240×1754)', w: 1240, h: 1754 },
];

function SizePicker({ w, h, onChange }: { w: number; h: number; onChange: (w: number, h: number) => void }) {
  return (
    <>
      <div className="preset-grid">
        {PRESETS.map((p) => (
          <button key={p.label} type="button" className={`preset ${p.w === w && p.h === h ? 'active' : ''}`} onClick={() => onChange(p.w, p.h)}>
            <span className="preset-shape" style={{ aspectRatio: `${p.w} / ${p.h}` }} />
            {p.label}
          </button>
        ))}
      </div>
      <div className="grid2">
        <NumberField label="Width" value={w} min={16} max={16384} precision={0} suffix="px" onChange={(v) => onChange(Math.round(v), h)} />
        <NumberField label="Height" value={h} min={16} max={16384} precision={0} suffix="px" onChange={(v) => onChange(w, Math.round(v))} />
      </div>
    </>
  );
}

function NewDialog() {
  const current = useDocument((s) => s.doc.canvas);
  const [name, setName] = useState('Untitled');
  const [w, setW] = useState(current.width);
  const [h, setH] = useState(current.height);
  const [saveFailed, setSaveFailed] = useState(false);
  const [style, setStyle] = useState<VideoStyle>(lastStyle);
  const [template, setTemplate] = useState<TemplateId | null>(lastTemplate);
  const remember = () => {
    rememberStyle(style);
    rememberTemplate(template);
  };
  const fileRef = useRef<HTMLInputElement>(null);
  /** Saves the current work, then clears everything for a fresh page (and imports the picked picture). */
  const start = async (files?: File[]) => {
    const s = documentStore.getState();
    if (!saveFailed && s.revision !== s.savedRevision && !(await cmd.saveNow(true))) {
      setSaveFailed(true);
      return;
    }
    remember();
    cmd.startFresh(name || 'Untitled', w, h, style, template);
    closeDialog();
    if (files?.length) await cmd.importImages(files);
  };
  return (
    <Dialog
      title="Start fresh"
      footer={
        <>
          <button type="button" className="btn" onClick={() => location.reload()} title="Reload the whole app (also gets the newest version). Your work stays saved.">
            Reload app
          </button>
          <div className="tb-spacer" />
          <button type="button" className="btn" onClick={closeDialog}>
            Cancel
          </button>
        </>
      }
    >
      <p className="note">
        This clears the screen so you can start a new picture. Your current work is saved first, and you can open it again later with <b>Open</b>.
      </p>
      {saveFailed && <p className="note warn">Your current work could not be saved. Tap a button again to start fresh anyway (the current work will be lost).</p>}
      <h3 className="new-step">1. Pick a ready-made video</h3>
      <TemplatePicker value={template} onPick={(id) => (setTemplate(id), setStyle(templateInfo(id)!.style))} />
      <h3 className="new-step">Or only a style</h3>
      <StylePicker value={template ? null : style} onPick={(s) => (setTemplate(null), setStyle(s))} />
      <h3 className="new-step">2. Start</h3>
      <div className="new-dialog-actions">
        <button type="button" className="btn primary" data-testid="new-with-image" onClick={() => fileRef.current?.click()}>
          <Icon name="image" size={16} /> Start fresh with a new picture
        </button>
        <button type="button" className="btn" data-testid="new-empty" onClick={() => void start()}>
          <Icon name="new" size={16} /> Start fresh with an empty page
        </button>
        <button type="button" className="btn" data-testid="new-outline-key" onClick={() => (remember(), cmd.openOutlineKeyDialog())} title="Make a picture with an AI picture maker where every part has its own outline colour; the colours set the drawing order">
          <Icon name="trace" size={16} /> Trace AI picture by outline colours
        </button>
        <button type="button" className="btn" data-testid="new-ai" onClick={() => (remember(), cmd.openDialog('ai'))} title="A free AI chat draws the picture for you; paste its answer to open it">
          <Icon name="wand" size={16} /> Draw with AI (paste from ChatGPT, Gemini…)
        </button>
        <button type="button" className="btn" data-testid="new-letters" onClick={() => cmd.openDialog('letters')} title="Numbers, letters and shapes become pictures. This page stays as it is.">
          <Icon name="letters" size={16} /> Letter videos (1 to 10, अ to अः, shapes)
        </button>
      </div>
      <input
        ref={fileRef}
        type="file"
        accept={IMPORT_ACCEPT}
        hidden
        data-testid="new-image-input"
        onChange={(e) => {
          const files = e.target.files ? Array.from(e.target.files) : [];
          e.target.value = '';
          if (files.length) void start(files);
        }}
      />
      <details className="new-more">
        <summary>Name and page size</summary>
        <label className="field">
          <span className="field-label">Name</span>
          <input value={name} onChange={(e) => setName(e.target.value)} />
        </label>
        <SizePicker w={w} h={h} onChange={(a, b) => (setW(a), setH(b))} />
      </details>
    </Dialog>
  );
}

function OpenDialog() {
  const [list, setList] = useState<storage.ProjectSummary[] | null>(null);
  const [error, setError] = useState<string | null>(null);
  const fileRef = useRef<HTMLInputElement>(null);
  const currentId = useDocument((s) => s.doc.id);
  const refresh = () =>
    storage
      .listProjects()
      .then(setList)
      .catch((e) => setError((e as Error).message));
  useEffect(() => {
    refresh();
  }, []);
  const importFile = async (f: File) => {
    try {
      const notes: string[] = [];
      const doc = await cmd.importProjectText(await f.text(), notes);
      await cmd.saveNow(true);
      toast(`Imported "${doc.name}"`, 'success');
      if (notes.length) toast(`Fixed: ${notes.join('; ')}.`, 'info');
      closeDialog();
    } catch (e) {
      toast(`Import failed: ${(e as Error).message}`, 'error');
    }
  };
  return (
    <Dialog
      title="Open project"
      wide
      footer={
        <>
          <input ref={fileRef} type="file" accept=".json,.prodraw,application/json" hidden onChange={(e) => {
              const f = e.target.files?.[0];
              e.target.value = ''; // the same file can be picked again
              if (f) void importFile(f);
            }} />
          <button type="button" className="btn" onClick={() => fileRef.current?.click()}>
            Import project file…
          </button>
          <button type="button" className="btn" onClick={() => cmd.openDialog('ai')}>
            Paste AI drawing…
          </button>
          <button type="button" className="btn" onClick={closeDialog}>
            Close
          </button>
        </>
      }
    >
      {error && <p className="error">{error}</p>}
      {!list && !error && <p className="muted">Loading saved projects…</p>}
      {list && list.length === 0 && <div className="panel-empty">No saved projects yet. Projects autosave to this browser while you work.</div>}
      {list && list.length > 0 && <p className="save-warn">These are saved only in this browser. Clearing the browser deletes them, so save a copy of the ones you want to keep.</p>}
      {list && list.length > 0 && (
        <div className="project-list">
          {list.map((p) => (
            <div key={p.id} className={`project-item ${p.id === currentId ? 'current' : ''}`}>
              <div>
                <strong>{p.name}</strong>
                <span className="muted small">
                  {new Date(p.updatedAt).toLocaleString()} · {p.objectCount} objects{p.id === currentId ? ' · open now' : ''}
                </span>
              </div>
              <div className="row">
                <button type="button" className="btn small" title="Save this project as a file in your downloads" onClick={() => void cmd.saveStoredCopy(p.id)}>
                  Save copy
                </button>
                <button
                  type="button"
                  className="btn small primary"
                  disabled={p.id === currentId}
                  onClick={async () => {
                    const s = documentStore.getState();
                    if (s.revision !== s.savedRevision) await cmd.saveNow(true);
                    await cmd.openStoredProject(p.id);
                    closeDialog();
                  }}
                >
                  Open
                </button>
                <button
                  type="button"
                  className="btn small danger"
                  disabled={p.id === currentId}
                  title={p.id === currentId ? 'Cannot delete the open project' : 'Delete permanently'}
                  onClick={async () => {
                    if (!window.confirm(`Delete "${p.name}" permanently?`)) return;
                    await storage.deleteProject(p.id);
                    refresh();
                  }}
                >
                  Delete
                </button>
              </div>
            </div>
          ))}
        </div>
      )}
    </Dialog>
  );
}

function CanvasDialog() {
  const canvas = useDocument((s) => s.doc.canvas);
  const [c, setC] = useState(canvas);
  const apply = () => {
    documentStore.getState().apply('Canvas settings', (d) => ({ ...d, canvas: c }));
    cmd.fitToScreen();
    closeDialog();
  };
  return (
    <Dialog
      title="Canvas settings"
      footer={
        <>
          <button type="button" className="btn" onClick={closeDialog}>
            Cancel
          </button>
          <button type="button" className="btn primary" onClick={apply}>
            Apply
          </button>
        </>
      }
    >
      <SizePicker w={c.width} h={c.height} onChange={(width, height) => setC({ ...c, width, height })} />
      <ColorField label="Background" value={c.background} onChange={(background) => setC({ ...c, background })} />
      <label className="check">
        <input type="checkbox" checked={c.transparent} onChange={(e) => setC({ ...c, transparent: e.target.checked })} /> Transparent background
      </label>
      <p className="note">Resizing the canvas never moves or scales your artwork; shapes outside the canvas stay editable.</p>
    </Dialog>
  );
}

type ExportFormat = ImageFormat | 'webm';

function VideoExport() {
  const doc = useDocument((s) => s.doc);
  const [height, setHeight] = useState<VideoSettings['height']>(1080);
  const [fps, setFps] = useState<VideoSettings['fps']>(doc.timeline.fps);
  const [quality, setQuality] = useState<'standard' | 'high'>('high');
  const [container, setContainer] = useState<VideoContainer>(() => (localStorage.getItem('prodraw.videoContainer') === 'webm' ? 'webm' : 'mp4'));
  const [mp4Ok, setMp4Ok] = useState<boolean | null>(null);
  const [progress, setProgress] = useState<ExportProgress | null>(null);
  const [error, setError] = useState<string | null>(null);
  const abort = useRef<AbortController | null>(null);
  useEffect(() => () => abort.current?.abort(), []);
  const duration = doc.timeline.duration;
  const size = outputSize(doc, height);
  const base = height === 720 ? 5e6 : height === 1080 ? 10e6 : 35e6;
  const bitrate = Math.round(base * (quality === 'high' ? 1.6 : 1) * (fps === 60 ? 1.5 : 1));
  const busy = !!progress;
  const soundCount = audibleClips(doc, duration).length;
  useEffect(() => {
    let live = true;
    setMp4Ok(null);
    void canExportMp4(size.width, size.height, fps, bitrate).then((ok) => live && setMp4Ok(ok));
    return () => {
      live = false;
    };
  }, [size.width, size.height, fps, bitrate]);
  const useMp4 = container === 'mp4' && mp4Ok !== false;
  const pickContainer = (c: VideoContainer) => {
    setContainer(c);
    try {
      localStorage.setItem('prodraw.videoContainer', c);
    } catch {
      /* storage unavailable */
    }
  };
  const run = async () => {
    setError(null);
    const ctrl = new AbortController();
    abort.current = ctrl;
    setProgress({ frame: 0, frames: Math.round(duration * fps), phase: 'rendering' });
    try {
      const res = await exportVideo(documentStore.getState().doc, { height, fps, duration, bitrate, container: useMp4 ? 'mp4' : 'webm' }, setProgress, ctrl.signal);
      // Success is reported only once the file exists and the download has started.
      downloadBlob(res.blob, `${safeFileName(doc.name)}-${res.height}p${fps}.${useMp4 ? 'mp4' : 'webm'}`);
      toast(`Exported video: ${res.width}×${res.height}, ${fps} fps, ${duration.toFixed(1)} s${res.audio ? ', with sound' : ''} (${res.blob.size > 1048576 ? `${(res.blob.size / 1048576).toFixed(1)} MB` : `${Math.max(1, Math.round(res.blob.size / 1024))} KB`})`, 'success');
      if (res.audioWarning) toast(res.audioWarning, 'warning');
      closeDialog();
    } catch (e) {
      if (e instanceof ExportCancelled) toast('Video export cancelled.', 'info');
      else setError((e as Error).message || String(e));
    } finally {
      abort.current = null;
      setProgress(null);
    }
  };
  const pct = progress ? Math.round((progress.frame / Math.max(1, progress.frames)) * 100) : 0;
  const all = useAllTools();
  return (
    <>
      <Select
        label="File type"
        value={useMp4 ? 'mp4' : 'webm'}
        options={[
          { value: 'mp4', label: mp4Ok === false ? 'MP4 (not supported by this browser at this size)' : 'MP4 (H.264) – plays everywhere', disabled: mp4Ok === false },
          // WebM is hidden unless "All tools" is on, or MP4 does not work in this browser.
          ...(all || mp4Ok === false || !useMp4 ? [{ value: 'webm' as const, label: 'WebM (VP9)' }] : []),
        ]}
        onChange={(v) => pickContainer(v as VideoContainer)}
      />
      <Select
        label="Resolution"
        value={String(height) as '1080'}
        options={[
          { value: '720' as '1080', label: `720p HD (${outputSize(doc, 720).width}×720)` },
          { value: '1080', label: `1080p Full HD (${outputSize(doc, 1080).width}×1080)` },
          { value: '2160' as '1080', label: `4K (${outputSize(doc, 2160).width}×2160)` },
        ]}
        onChange={(v) => setHeight(Number(v) as VideoSettings['height'])}
      />
      <Select
        label="Frame rate"
        value={String(fps) as '30'}
        options={[
          { value: '24' as '30', label: '24 fps' },
          { value: '30', label: '30 fps' },
          { value: '60' as '30', label: '60 fps' },
        ]}
        onChange={(v) => setFps(Number(v) as VideoSettings['fps'])}
      />
      <Select
        label="Quality"
        value={quality}
        options={[
          { value: 'standard', label: 'Standard (smaller file)' },
          { value: 'high', label: 'High' },
        ]}
        onChange={setQuality}
      />
      <div className="row">
        <span className="muted small">
          Length {duration.toFixed(1)} s ({Math.round(duration * fps)} frames) · {size.width}×{size.height}
        </span>
        <button type="button" className="btn small" disabled={busy} onClick={cmd.fitTimelineToAnimation} title="Set the timeline length to the end of the animation">
          Fit length to animation
        </button>
      </div>
      {progress && (
        <div className="progress" role="progressbar" aria-valuenow={pct} aria-valuemin={0} aria-valuemax={100}>
          <div className="progress-bar" style={{ width: `${pct}%` }} />
          <span>{progress.phase === 'sound' ? 'Mixing the sound…' : progress.phase === 'finishing' ? 'Finishing the file…' : `Rendering frame ${progress.frame} of ${progress.frames} (${pct}%)`}</span>
        </div>
      )}
      <p className="note">
        {soundCount ? `Sound: ${soundCount} ${soundCount === 1 ? 'sound' : 'sounds'} will be mixed into the video. ` : 'No sound yet. '}
        <button type="button" className="link-btn" disabled={busy} onClick={() => cmd.openDialog('audio')}>
          {soundCount ? 'Change sound' : 'Add music or voice'}
        </button>
      </p>
      <p className="note">{useMp4 ? 'MP4 video (H.264), ready for phones, YouTube and video editors.' : 'WebM video (VP9).'} Frames are rendered one by one at exact times, so the video is smooth even if rendering is slow.</p>
      {error && <p className="error">Video export failed: {error}</p>}
      <div className="row end">
        {busy ? (
          <button type="button" className="btn" onClick={() => abort.current?.abort()}>
            Cancel
          </button>
        ) : (
          <button type="button" className="btn primary" onClick={run} data-testid="export-video">
            Export video
          </button>
        )}
      </div>
    </>
  );
}

function ExportDialog({ initial = 'png' }: { initial?: ExportFormat }) {
  const doc = useDocument((s) => s.doc);
  const [format, setFormat] = useState<ExportFormat>(initial);
  const [scale, setScale] = useState(1);
  const [transparent, setTransparent] = useState(doc.canvas.transparent);
  const [quality, setQuality] = useState(92);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const run = async () => {
    if (format === 'webm') return;
    setBusy(true);
    setError(null);
    try {
      const blob = await exportImage(documentStore.getState().doc, { format, scale, transparent, quality: quality / 100 });
      downloadBlob(blob, `${safeFileName(doc.name)}.${format}`);
      toast(`Exported ${format.toUpperCase()} (${(blob.size / 1024).toFixed(0)} KB)`, 'success');
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setBusy(false);
    }
  };
  const all = useAllTools();
  return (
    <Dialog
      title="Export"
      footer={
        format === 'webm' ? undefined : (
          <>
            <button type="button" className="btn" onClick={() => cmd.saveCopy()}>
              Download project file
            </button>
            <button type="button" className="btn primary" disabled={busy} onClick={run}>
              {busy ? 'Exporting…' : `Export ${format.toUpperCase()}`}
            </button>
          </>
        )
      }
    >
      <div className="seg wide">
        {(['png', 'jpg', 'svg', 'webm'] as ExportFormat[]).filter((f) => f !== 'svg' || all || format === 'svg').map((f) => (
          <button key={f} type="button" className={format === f ? 'active' : ''} onClick={() => setFormat(f)}>
            {f === 'webm' ? 'Video' : f.toUpperCase()}
          </button>
        ))}
      </div>
      {format === 'webm' ? (
        <VideoExport />
      ) : (
        <>
          {format !== 'svg' && (
            <>
              <Select
                label="Resolution"
                value={String(scale) as '0.5'}
                options={[0.5, 1, 2, 3, 4].map((s) => ({ value: String(s) as '0.5', label: `${s}× — ${Math.round(doc.canvas.width * s)}×${Math.round(doc.canvas.height * s)}` }))}
                onChange={(v) => setScale(Number(v))}
              />
              {format === 'jpg' && <NumberField label="Quality" value={quality} min={10} max={100} suffix="%" precision={0} onChange={setQuality} />}
            </>
          )}
          {format !== 'jpg' && (
            <label className="check">
              <input type="checkbox" checked={transparent} onChange={(e) => setTransparent(e.target.checked)} /> Transparent background
            </label>
          )}
          {format === 'svg' && <p className="note">SVG keeps every shape as an editable vector path.</p>}
          {error && <p className="error">Export failed: {error}</p>}
        </>
      )}
    </Dialog>
  );
}

function SettingsDialog() {
  const p = usePrefs((s) => s);
  const set = prefsStore.getState().set;
  return (
    <Dialog title="Settings">
      <label className="check">
        <input type="checkbox" checked={p.autosave} onChange={(e) => set({ autosave: e.target.checked })} /> Autosave to this browser
      </label>
      <label className="check">
        <input type="checkbox" checked={p.showRulers} onChange={(e) => set({ showRulers: e.target.checked })} /> Show rulers
      </label>
      <label className="check">
        <input type="checkbox" checked={p.showGrid} onChange={(e) => set({ showGrid: e.target.checked })} /> Show grid
      </label>
      <label className="check">
        <input type="checkbox" checked={p.snapToGrid} onChange={(e) => set({ snapToGrid: e.target.checked })} /> Snap to grid
      </label>
      <NumberField label="Grid size" value={p.gridSize} min={2} max={500} precision={0} suffix="px" onChange={(v) => set({ gridSize: Math.round(v) })} />
      <p className="note">Preferences are stored locally in this browser.</p>
    </Dialog>
  );
}

const SHORTCUTS: [string, string][] = [
  ['Ctrl+N / O / S', 'New / Open / Save'],
  ['Ctrl+Z / Ctrl+Shift+Z', 'Undo / Redo (also Ctrl+Y)'],
  ['Ctrl+C / X / V / D', 'Copy / Cut / Paste / Duplicate'],
  ['Delete', 'Delete selected objects or nodes'],
  ['Ctrl+A', 'Select all (nodes in Node tool)'],
  ['Ctrl+] / [  (+Shift)', 'Bring forward / backward (front / back)'],
  ['Space', 'Play / pause the animation (same spot)'],
  ['Space + drag', 'Pan canvas'],
  ['+ / − / Ctrl+0 / Ctrl+1', 'Zoom in / out / fit / 100%'],
  ['Arrow keys (+Shift)', 'Nudge 1px (10px)'],
  ['Enter / Esc', 'Pen: finish path · Esc: deselect'],
  ["Ctrl+' / Ctrl+R", 'Toggle grid / rulers'],
  ['X', 'Swap fill & stroke colours'],
];

function ShortcutsDialog() {
  return (
    <Dialog title="Keyboard shortcuts" wide>
      <div className="shortcut-grid">
        <div>
          <h3>Tools</h3>
          {TOOL_ORDER.map((t) => (
            <div key={t.id} className="shortcut">
              <kbd>{t.key}</kbd>
              <span>
                {TOOLS[t.id].label}
                {TOOLS[t.id].comingIn ? ` (${TOOLS[t.id].comingIn})` : ''}
              </span>
            </div>
          ))}
        </div>
        <div>
          <h3>Editing</h3>
          {SHORTCUTS.map(([k, v]) => (
            <div key={k} className="shortcut">
              <kbd>{k}</kbd>
              <span>{v}</span>
            </div>
          ))}
        </div>
      </div>
    </Dialog>
  );
}

export function Dialogs() {
  const d = useUi((s) => s.dialog);
  switch (d) {
    case 'new':
      return <NewDialog />;
    case 'open':
      return <OpenDialog />;
    case 'canvas':
      return <CanvasDialog />;
    case 'export':
      return <ExportDialog />;
    case 'export-video':
      return <ExportDialog initial="webm" />;
    case 'settings':
      return <SettingsDialog />;
    case 'trace':
      return <TraceDialog />;
    case 'outlinekey':
      return <OutlineKeyDialog />;
    case 'text':
      return <TextDialog />;
    case 'audio':
      return <AudioDialog />;
    case 'theme':
      return <ThemeDialog />;
    case 'story':
      return <StoryDialog />;
    case 'style':
      return <StyleDialog />;
    case 'save':
      return <SaveDialog />;
    case 'painter':
      return <PainterDialog />;
    case 'letters':
      return (
        <Suspense fallback={null}>
          <LettersStudio />
        </Suspense>
      );
    case 'talk':
      return <TalkDialog />;
    case 'stickers':
      return <StickerDialog />;
    case 'realbrush':
      return <RealBrushDialog />;
    case 'shortcuts':
      return <ShortcutsDialog />;
    case 'ai':
      return <AiDialog />;
    default:
      return null;
  }
}

export function Toasts() {
  const toasts = useUi((s) => s.toasts);
  return (
    <div className="toasts" role="status" aria-live="polite">
      {toasts.map((t) => (
        <div key={t.id} className={`toast ${t.kind}`} onClick={() => uiStore.getState().dismissToast(t.id)}>
          {t.text}
        </div>
      ))}
    </div>
  );
}
