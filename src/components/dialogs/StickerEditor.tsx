/** Move and resize the moving stickers (the eyes and mouth of a talking picture, stars…) on a small copy of the picture. */
import { useMemo, useRef, useState, type PointerEvent } from 'react';
import type { Id, PathObject } from '@/types/document';
import { useDocument } from '@/stores/hooks';
import { documentToSvg } from '@/engine/rendering/paint';
import { isFacePart, stickerBody, stickerObjects } from '@/engine/theme/stickers';
import { placeStickers, type StickerPlace } from '@/app/commands';
import { Slider } from '../common/Fields';

/** A sticker is about this wide in its 100 box. */
const PART = 60;

export function StickerEditor() {
  const doc = useDocument((d) => d.doc);
  const { width: W, height: H } = doc.canvas;
  const svg = useRef<SVGSVGElement>(null);
  /** What is being dragged or resized now; it goes into the picture (one undo step) when you let go. */
  const [live, setLive] = useState<Record<Id, StickerPlace>>({});
  const drag = useRef<{ id: Id; dx: number; dy: number } | null>(null);
  /** The sticker the size is for (the talking face has its own sizes). */
  const [picked, setPicked] = useState<Id | null>(null);
  const parts = stickerObjects(doc);
  const picture = useMemo(() => {
    const objects = Object.fromEntries(Object.entries(doc.objects).map(([id, o]) => [id, o.sticker ? { ...o, visible: false } : o]));
    return `data:image/svg+xml;charset=utf-8,${encodeURIComponent(documentToSvg({ ...doc, objects }))}`;
  }, [doc]);
  if (!parts.length) return null;

  const now = (o: PathObject): StickerPlace => live[o.id] ?? { x: o.transform.x, y: o.transform.y, k: 1 };
  const commit = () => {
    if (Object.keys(live).length) placeStickers(live);
    setLive({});
  };
  const at = (e: PointerEvent) => {
    const r = svg.current!.getBoundingClientRect();
    return { x: ((e.clientX - r.left) / r.width) * W, y: ((e.clientY - r.top) / r.height) * H };
  };
  const face = parts.filter((o) => isFacePart(o.sticker));
  const others = parts.filter((o) => !isFacePart(o.sticker));
  const other = others.find((o) => o.id === picked) ?? others[others.length - 1];
  const wide = (o: PathObject) => (Math.abs(o.transform.scaleX) * PART * 100) / W;
  const size = (label: string, list: PathObject[], testid: string) => {
    if (!list.length) return null;
    const value = Math.max(...list.map((o) => wide(o) * now(o).k));
    return (
      <div data-testid={testid}>
        <Slider label={label} value={Math.round(value * 2) / 2} min={2} max={Math.max(40, Math.ceil(Math.max(...list.map(wide))))} step={0.5} onChange={(v) => setLive({ ...live, ...Object.fromEntries(list.map((o) => [o.id, { ...now(o), k: v / wide(o) }])) })} onCommit={commit} />
      </div>
    );
  };
  return (
    <div className="sticker-editor" data-testid="sticker-editor">
      <svg ref={svg} viewBox={`0 0 ${W} ${H}`} style={{ aspectRatio: `${W} / ${H}`, width: `min(100%, ${Math.round((280 * W) / H)}px)` }} role="img" aria-label="Your picture with its moving stickers">
        <image href={picture} width={W} height={H} />
        {parts.map((o) => {
          const p = now(o);
          return (
            <g
              key={o.id}
              data-part={o.sticker!.variant}
              transform={`translate(${p.x} ${p.y}) rotate(${o.transform.rotation}) scale(${o.transform.scaleX * p.k} ${o.transform.scaleY * p.k})`}
              onPointerDown={(e) => {
                setPicked(o.id);
                const q = at(e);
                drag.current = { id: o.id, dx: p.x - q.x, dy: p.y - q.y };
                e.currentTarget.setPointerCapture(e.pointerId);
              }}
              onPointerMove={(e) => {
                const d = drag.current;
                if (d?.id !== o.id) return;
                const q = at(e);
                setLive({ ...live, [o.id]: { ...p, x: Math.max(0, Math.min(W, q.x + d.dx)), y: Math.max(0, Math.min(H, q.y + d.dy)) } });
              }}
              onPointerUp={() => {
                drag.current = null;
                commit();
              }}
              onPointerCancel={() => {
                drag.current = null;
                setLive({});
              }}
            >
              <circle r={48} fill="transparent" {...(o === other ? { stroke: '#7c5cff', strokeWidth: 3, strokeDasharray: '8 6' } : {})} />
              <g dangerouslySetInnerHTML={{ __html: stickerBody(o.sticker!, 0) }} />
            </g>
          );
        })}
      </svg>
      <div className="sticker-sizes">
        <p className="note">
          {face.length ? 'Drag an eye, the mouth or any other moving sticker to move it.' : 'Drag a sticker to move it. Tap it to change its size.'}
        </p>
        {size('Eye size', face.filter((o) => o.sticker!.kind === 'eyes'), 'face-eyes')}
        {size('Mouth size', face.filter((o) => o.sticker!.kind === 'mouth'), 'face-mouth')}
        {other && size(`${other.name}: size`, [other], 'sticker-size')}
      </div>
    </div>
  );
}
