/**
 * Canvas workspace: hosts the artboard (SVG layers), the screen-space overlay,
 * grid and rulers, and routes pointer / wheel input to the active tool with
 * correct screen → document coordinate conversion at any zoom.
 */
import { useEffect, useRef } from 'react';
import { useDocument, usePrefs, useTool, useView } from '@/stores/hooks';
import { viewStore } from '@/stores/viewStore';
import { toolStore } from '@/stores/toolStore';
import { uiStore } from '@/stores/uiStore';
import { documentStore } from '@/stores/documentStore';
import { selectionStore } from '@/stores/selectionStore';
import { getActiveTool } from '@/engine/tools/registry';
import { keyState } from '@/engine/tools/keyState';
import { hitTestDocument, hitTestObject } from '@/engine/selection/geometry';
import type { ToolPointer } from '@/engine/tools/types';
import { SceneView } from './SceneView';
import { Overlay } from './Overlay';
import { NameMover } from './NameMover';
import { Rulers } from './Rulers';
import { ContextMenu } from './ContextMenu';
import { flushLiveEdit, pickInOrder } from '@/app/commands';
import { cursorStore } from '@/stores/cursorStore';
import { prefsStore } from '@/stores/prefsStore';
import { useIsMobile } from '@/hooks/useIsMobile';

function GridOverlay() {
  const show = usePrefs((s) => s.showGrid && s.allTools);
  const size = usePrefs((s) => s.gridSize);
  const zoom = useView((s) => s.zoom);
  const panX = useView((s) => s.panX);
  const panY = useView((s) => s.panY);
  const w = useDocument((s) => s.doc.canvas.width);
  const h = useDocument((s) => s.doc.canvas.height);
  if (!show) return null;
  let step = size * zoom;
  let mult = 1;
  while (step * mult < 6) mult *= 2;
  step *= mult;
  const major = step * 5;
  return (
    <svg className="grid-overlay" width="100%" height="100%">
      <defs>
        <pattern id="grid-minor" width={step} height={step} patternUnits="userSpaceOnUse" x={panX} y={panY}>
          <path d={`M${step} 0H0V${step}`} fill="none" stroke="rgba(80,90,160,0.18)" strokeWidth={1} />
        </pattern>
        <pattern id="grid-major" width={major} height={major} patternUnits="userSpaceOnUse" x={panX} y={panY}>
          <rect width={major} height={major} fill="url(#grid-minor)" />
          <path d={`M${major} 0H0V${major}`} fill="none" stroke="rgba(80,90,160,0.35)" strokeWidth={1} />
        </pattern>
      </defs>
      <rect x={panX} y={panY} width={w * zoom} height={h * zoom} fill="url(#grid-major)" />
    </svg>
  );
}

function Artboard() {
  const zoom = useView((s) => s.zoom);
  const panX = useView((s) => s.panX);
  const panY = useView((s) => s.panY);
  const canvas = useDocument((s) => s.doc.canvas);
  return (
    <div
      className="artboard"
      style={{ transform: `translate(${panX}px, ${panY}px)`, width: canvas.width * zoom, height: canvas.height * zoom }}
    >
      <div className={`artboard-bg ${canvas.transparent ? 'checker' : ''}`} style={canvas.transparent ? undefined : { background: canvas.background }} />
      <SceneView />
    </div>
  );
}

function EmptyHint() {
  const empty = useDocument((s) => !s.doc.painter && Object.keys(s.doc.objects).length === 0);
  const tool = useTool((s) => s.active);
  const drafting = useTool((s) => !!s.interaction.penDraft);
  const mobile = useIsMobile();
  if (!empty || drafting) return null;
  return (
    <div className="empty-hint">
      {mobile ? (
        <>Pick a tool below and draw with your finger. Use two fingers to zoom and move.</>
      ) : tool === 'pen' ? (
        <>Click to place points, drag to curve. Click the first point to close a fillable shape.</>
      ) : (
        <>
          Press <kbd>P</kbd> for the Pen tool or <kbd>U</kbd> for shapes to start drawing.
        </>
      )}
    </div>
  );
}

export function Workspace() {
  const ref = useRef<HTMLDivElement>(null);
  const dragging = useRef<{ pointerId: number; panning: boolean; last: { x: number; y: number }; histLen: number; penLen: number } | null>(null);
  // Touch fingers currently on the canvas (screen coords), for two-finger pinch zoom / pan.
  const touches = useRef(new Map<number, { x: number; y: number }>());
  const pinch = useRef<{ dist: number; mid: { x: number; y: number } } | null>(null);
  const showRulers = usePrefs((s) => s.showRulers && s.allTools);

  // Viewport size tracking + initial fit.
  useEffect(() => {
    const el = ref.current!;
    let first = true;
    const ro = new ResizeObserver(() => {
      const r = el.getBoundingClientRect();
      const v = viewStore.getState();
      // Keep the view centred on the same document point when the workspace resizes.
      if (!first) v.setPan(v.panX + (r.width - v.viewportW) / 2, v.panY + (r.height - v.viewportH) / 2);
      v.setViewport(r.width, r.height);
      if (first) {
        const { width, height } = documentStore.getState().doc.canvas;
        v.fit(width, height);
        first = false;
      }
    });
    ro.observe(el);
    return () => ro.disconnect();
  }, []);

  // Wheel: pan, Ctrl/⌘ (or trackpad pinch) zooms at cursor.
  useEffect(() => {
    const el = ref.current!;
    const onWheel = (e: WheelEvent) => {
      e.preventDefault();
      const r = el.getBoundingClientRect();
      const p = { x: e.clientX - r.left, y: e.clientY - r.top };
      const v = viewStore.getState();
      if (e.ctrlKey || e.metaKey) {
        const factor = Math.exp(-e.deltaY * (e.deltaMode === 1 ? 0.05 : 0.0025));
        v.zoomAt(v.zoom * factor, p);
      } else {
        const k = e.deltaMode === 1 ? 16 : 1;
        if (e.shiftKey) v.panBy(-e.deltaY * k, -e.deltaX * k);
        else v.panBy(-e.deltaX * k, -e.deltaY * k);
      }
    };
    el.addEventListener('wheel', onWheel, { passive: false });
    return () => el.removeEventListener('wheel', onWheel);
  }, []);

  const toPointer = (e: React.PointerEvent | React.MouseEvent): ToolPointer => {
    const r = ref.current!.getBoundingClientRect();
    const screen = { x: e.clientX - r.left, y: e.clientY - r.top };
    const pe = e as React.PointerEvent;
    return {
      screen,
      doc: viewStore.getState().toDoc(screen),
      button: e.button,
      shift: e.shiftKey,
      alt: e.altKey,
      ctrl: e.ctrlKey || e.metaKey,
      pressure: pe.pressure ?? 0.5,
      pointerType: pe.pointerType ?? 'mouse',
      detail: e.detail,
    };
  };

  const updateCursor = (p: ToolPointer | null) => {
    const el = ref.current;
    if (!el) return;
    if (keyState.space || dragging.current?.panning) {
      el.style.cursor = dragging.current?.panning ? 'grabbing' : 'grab';
      return;
    }
    if (uiStore.getState().orderPick) {
      el.style.cursor = 'pointer';
      return;
    }
    const tool = getActiveTool();
    el.style.cursor = typeof tool.cursor === 'function' ? tool.cursor(p) : tool.cursor;
  };

  // Refresh the cursor when the tool changes or Space is pressed.
  const active = useTool((s) => s.active);
  useEffect(() => updateCursor(null), [active]);
  useEffect(() => {
    const h = () => updateCursor(null);
    window.addEventListener('keydown', h);
    window.addEventListener('keyup', h);
    return () => {
      window.removeEventListener('keydown', h);
      window.removeEventListener('keyup', h);
    };
  }, []);

  const pinchState = () => {
    const [a, b] = [...touches.current.values()];
    return { dist: Math.max(1, Math.hypot(a.x - b.x, a.y - b.y)), mid: { x: (a.x + b.x) / 2, y: (a.y + b.y) / 2 } };
  };

  /** A second finger landed: undo whatever the first finger started and switch to pinch. */
  const startPinch = () => {
    const d = dragging.current;
    if (d && !d.panning) {
      const tool = getActiveTool();
      const screen = touches.current.get(d.pointerId) ?? d.last;
      tool.onUp?.({ screen, doc: viewStore.getState().toDoc(screen), button: 0, shift: false, alt: false, ctrl: false, pressure: 0, pointerType: 'touch', detail: 0 });
      while (documentStore.getState().past.length > d.histLen) documentStore.getState().undo();
      const pen = toolStore.getState().interaction.penDraft;
      if (pen && pen.length > d.penLen) tool.onKeyDown?.(new KeyboardEvent('keydown', { key: 'Backspace' }));
    }
    dragging.current = null;
    pinch.current = pinchState();
  };

  const onPointerDown = (e: React.PointerEvent) => {
    if (e.button === 2) return; // context menu handles right click
    uiStore.getState().setContextMenu(null);
    flushLiveEdit();
    (document.activeElement as HTMLElement | null)?.blur?.();
    ref.current!.setPointerCapture(e.pointerId);
    const p = toPointer(e);
    if (e.pointerType === 'touch') {
      touches.current.set(e.pointerId, p.screen);
      if (touches.current.size >= 2) {
        if (!pinch.current) startPinch();
        else pinch.current = pinchState();
        return;
      }
    }
    const panning = e.button === 1 || keyState.space || toolStore.getState().active === 'hand';
    dragging.current = {
      pointerId: e.pointerId,
      panning,
      last: p.screen,
      histLen: documentStore.getState().past.length,
      penLen: toolStore.getState().interaction.penDraft?.length ?? 0,
    };
    if (panning) {
      if (keyState.space) keyState.spacePanned = true;
      e.preventDefault();
      updateCursor(p);
      return;
    }
    const pick = uiStore.getState().orderPick;
    if (pick) {
      // "Click shapes in order": topmost shape of that layer under the pointer.
      const doc = documentStore.getState().doc;
      const layer = doc.layers[pick.layerId];
      const tol = 6 / viewStore.getState().zoom;
      const ids = layer?.objectIds ?? [];
      for (let i = ids.length - 1; i >= 0; i--) {
        const o = doc.objects[ids[i]];
        if (o?.visible && hitTestObject(o, p.doc, { tolerance: tol, interiorOfClosed: true })) {
          pickInOrder(o.id);
          break;
        }
      }
      dragging.current = null;
      return;
    }
    getActiveTool().onDown?.(p);
    updateCursor(p);
  };

  const onPointerMove = (e: React.PointerEvent) => {
    const p = toPointer(e);
    if (e.pointerType === 'touch' && touches.current.has(e.pointerId)) {
      touches.current.set(e.pointerId, p.screen);
      if (pinch.current) {
        if (touches.current.size < 2) return;
        const next = pinchState();
        const v = viewStore.getState();
        v.panBy(next.mid.x - pinch.current.mid.x, next.mid.y - pinch.current.mid.y);
        v.zoomAt(v.zoom * (next.dist / pinch.current.dist), next.mid);
        pinch.current = next;
        return;
      }
    }
    const native = e.nativeEvent as PointerEvent;
    if (dragging.current && typeof native.getCoalescedEvents === 'function') {
      const r = ref.current!.getBoundingClientRect();
      const v = viewStore.getState();
      const list = native.getCoalescedEvents();
      if (list.length > 1) p.coalesced = list.map((c) => ({ doc: v.toDoc({ x: c.clientX - r.left, y: c.clientY - r.top }), pressure: c.pressure }));
    }
    cursorStore.setState({ x: p.doc.x, y: p.doc.y, inside: true });
    const d = dragging.current;
    if (d?.panning) {
      viewStore.getState().panBy(p.screen.x - d.last.x, p.screen.y - d.last.y);
      d.last = p.screen;
      return;
    }
    getActiveTool().onMove?.(p, !!d && d.pointerId === e.pointerId);
    updateCursor(p);
  };

  const onPointerUp = (e: React.PointerEvent) => {
    if (e.pointerType === 'touch') {
      touches.current.delete(e.pointerId);
      if (pinch.current) {
        // Stay in pinch mode until every finger is lifted, so no stray tool action fires.
        if (touches.current.size === 0) pinch.current = null;
        return;
      }
    }
    const d = dragging.current;
    if (!d || d.pointerId !== e.pointerId) return;
    dragging.current = null;
    const p = toPointer(e);
    if (!d.panning) getActiveTool().onUp?.(p);
    updateCursor(p);
  };

  const onDoubleClick = (e: React.MouseEvent) => {
    if (keyState.space) return;
    getActiveTool().onDoubleClick?.(toPointer(e));
  };

  const onContextMenu = (e: React.MouseEvent) => {
    e.preventDefault();
    if (!prefsStore.getState().allTools) return;
    const p = toPointer(e);
    const doc = documentStore.getState().doc;
    const hit = hitTestDocument(doc, p.doc, { tolerance: 6 / viewStore.getState().zoom, interiorOfClosed: true });
    const sel = selectionStore.getState();
    if (hit && !sel.objectIds.includes(hit.id)) sel.setObjects([hit.id]);
    uiStore.getState().setContextMenu({ screen: p.screen, objectId: hit?.id ?? null });
  };

  const onPointerLeave = () => {
    cursorStore.setState({ inside: false });
    const ix = toolStore.getState().interaction;
    if (ix.hoverObjectId || ix.hoverSegment || ix.penCursor || ix.brushCursor) toolStore.getState().setInteraction({ hoverObjectId: null, hoverSegment: null, penCursor: null, brushCursor: null });
  };

  return (
    <div className={`workspace-frame ${showRulers ? 'with-rulers' : ''}`}>
      {showRulers && <Rulers />}
      <div
        ref={ref}
        className="workspace"
        onPointerDown={onPointerDown}
        onPointerMove={onPointerMove}
        onPointerUp={onPointerUp}
        onPointerCancel={onPointerUp}
        onPointerLeave={onPointerLeave}
        onDoubleClick={onDoubleClick}
        onContextMenu={onContextMenu}
        onDragOver={(e) => e.preventDefault()}
        onDrop={(e) => {
          e.preventDefault();
          window.dispatchEvent(new CustomEvent('prodraw:drop', { detail: e.dataTransfer.files }));
        }}
      >
        <Artboard />
        <GridOverlay />
        <Overlay />
        <NameMover />
        <EmptyHint />
        <ContextMenu />
      </div>
    </div>
  );
}

