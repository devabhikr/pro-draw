/**
 * "Move the colour name": the colour name pop-up shows on the picture and can be
 * dragged (mouse or finger) or put where you tap. The video uses that place.
 */
import { useRef, useState } from 'react';
import type { Vec2 } from '@/types/document';
import { useDocument, useUi, useView } from '@/stores/hooks';
import { uiStore } from '@/stores/uiStore';
import { viewStore } from '@/stores/viewStore';
import { learnedColours } from '@/engine/theme/fun';
import { learnName, nameSize, nameSpot, nameUnit } from '@/engine/theme/learn';
import * as cmd from '@/app/commands';

export function NameMover() {
  const on = useUi((s) => s.moveName);
  const doc = useDocument((s) => s.doc);
  const zoom = useView((s) => s.zoom);
  useView((s) => s.panX + s.panY);
  const [drag, setDrag] = useState<Vec2 | null>(null);
  const box = useRef<HTMLDivElement>(null);
  if (!on) return null;
  const colour = learnedColours(doc)[0]?.colour ?? '#e63946';
  const name = learnName(doc, colour);
  const u = nameUnit(doc);
  const placed = drag ?? doc.theme?.namePos;
  const { width: W, height: H } = doc.canvas;
  const spot = nameSpot({ ...doc, theme: { ...doc.theme!, namePos: placed ?? { x: W / 2, y: H * 0.15 } } }, { x: 0, y: 0 }, u, name);
  const s = viewStore.getState().toScreen(spot);
  const toDoc = (e: React.PointerEvent): Vec2 => {
    const r = box.current!.getBoundingClientRect();
    const p = viewStore.getState().toDoc({ x: e.clientX - r.left, y: e.clientY - r.top });
    return { x: Math.round(p.x), y: Math.round(p.y) };
  };
  const done = () => uiStore.setState({ moveName: false });
  return (
    <div
      ref={box}
      className="name-mover"
      data-testid="name-mover"
      onPointerDown={(e) => {
        e.stopPropagation();
        e.currentTarget.setPointerCapture(e.pointerId);
        setDrag(toDoc(e));
      }}
      onPointerMove={(e) => {
        e.stopPropagation();
        if (drag) setDrag(toDoc(e));
      }}
      onPointerUp={(e) => {
        e.stopPropagation();
        if (drag) cmd.setTheme({ namePos: drag });
        setDrag(null);
      }}
      onPointerCancel={() => setDrag(null)}
    >
      <div
        className="name-mover-label"
        style={{ left: s.x, top: s.y, fontSize: nameSize(u) * zoom, color: colour, opacity: placed ? 1 : 0.6 }}
      >
        {name}
      </div>
      <div className="name-mover-bar" onPointerDown={(e) => e.stopPropagation()}>
        <span>{placed ? 'Drag the colour name, or tap where it should go.' : 'Now the name shows next to the colour box. Drag it, or tap where it should go.'}</span>
        {placed && (
          <button type="button" className="btn" data-testid="name-reset" onClick={() => cmd.setTheme({ namePos: undefined })}>
            Next to colour box
          </button>
        )}
        <button type="button" className="btn primary" data-testid="name-done" onClick={done}>
          Done
        </button>
      </div>
    </div>
  );
}
