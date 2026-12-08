/**
 * Screen-space interaction overlay: selection boxes, transform handles, Bezier
 * nodes and handles, pen preview, marquee, shape preview. Handle sizes stay
 * constant at any zoom because everything is drawn in screen pixels.
 */
import type { Anchor, SceneObject, Vec2 } from '@/types/document';
import { useAnimation, useDocument, useSelection, useTool, useUi, useView } from '@/stores/hooks';
import { drawOrder, FLOW_LINE, FLOW_SHAPE, hasDrawAnim, isOpenLine, objectRings } from '@/engine/animation/drawAnim';
import { hitTestObject, worldBounds } from '@/engine/selection/geometry';
import { fromTransform, multiply, toSvgMatrix, type Matrix } from '@/engine/math/matrix';
import { toSvgPathData } from '@/engine/paths/pathOps';
import { buildShape } from '@/engine/paths/primitives';
import { visibleNodes } from '@/engine/selection/nodeHandles';
import { boxHandles, localPoint } from '@/engine/selection/transformBox';
import { orientedBox, selectionBounds } from '@/engine/selection/geometry';
import { ROTATE_HANDLE_PX } from '@/engine/tools/SelectTool';
import { geometryBounds } from '@/engine/paths/pathOps';

const ACCENT = 'var(--accent)';

function Outline({ o, view, width = 1.25, color = ACCENT }: { o: SceneObject; view: Matrix; width?: number; color?: string }) {
  return <path d={toSvgPathData(o.geometry)} transform={toSvgMatrix(multiply(view, fromTransform(o.transform)))} fill="none" stroke={color} strokeWidth={width} vectorEffect="non-scaling-stroke" />;
}

const sp = (view: Matrix, p: Vec2): Vec2 => ({ x: p.x * view[0] + view[4], y: p.y * view[3] + view[5] });

function AnchorMark({ p, selected, type, start }: { p: Vec2; selected: boolean; type: string; start?: boolean }) {
  const s = selected ? 7 : 6;
  const fill = selected ? ACCENT : '#fff';
  if (type === 'corner')
    return <rect x={p.x - s / 2} y={p.y - s / 2} width={s} height={s} fill={fill} stroke={ACCENT} strokeWidth={1.25} rx={start ? 0 : 0.5} />;
  return <circle cx={p.x} cy={p.y} r={s / 2 + 0.5} fill={fill} stroke={ACCENT} strokeWidth={1.25} />;
}

function HandleLine({ from, to }: { from: Vec2; to: Vec2 }) {
  return (
    <g>
      <line x1={from.x} y1={from.y} x2={to.x} y2={to.y} stroke={ACCENT} strokeWidth={1} />
      <circle cx={to.x} cy={to.y} r={3.5} fill={ACCENT} stroke="#fff" strokeWidth={1} />
    </g>
  );
}

function PenPreview({ view }: { view: Matrix }) {
  const draft = useTool((s) => s.interaction.penDraft);
  const cursor = useTool((s) => s.interaction.penCursor);
  const canClose = useTool((s) => s.interaction.penCanClose);
  const stroke = useTool((s) => s.stroke);
  const zoom = view[0];
  if (!draft || !draft.length) return null;
  const d = toSvgPathData({ anchors: draft, closed: false });
  const last = draft[draft.length - 1];
  const lp = sp(view, last);
  const showRubber = cursor && !(cursor.x === last.x && cursor.y === last.y);
  let rubber = '';
  if (showRubber && cursor) {
    const target = canClose ? draft[0] : null;
    const c1 = last.hout ? { x: last.x + last.hout.x, y: last.y + last.hout.y } : last;
    const end = target ?? cursor;
    const c2 = target && target.hin ? { x: target.x + target.hin.x, y: target.y + target.hin.y } : end;
    const a = sp(view, last);
    const b = sp(view, c1);
    const c = sp(view, c2);
    const e = sp(view, end);
    rubber = `M${a.x} ${a.y}C${b.x} ${b.y} ${c.x} ${c.y} ${e.x} ${e.y}`;
  }
  const strokeColor = stroke.paint.kind === 'solid' ? stroke.paint.color : '#222';
  const handlesFor = (a: Anchor, i: number) => {
    if (i < draft.length - 2) return null;
    const p = sp(view, a);
    return (
      <g key={a.id}>
        {a.hin && i > 0 && <HandleLine from={p} to={sp(view, { x: a.x + a.hin.x, y: a.y + a.hin.y })} />}
        {a.hout && <HandleLine from={p} to={sp(view, { x: a.x + a.hout.x, y: a.y + a.hout.y })} />}
      </g>
    );
  };
  return (
    <g>
      <path d={d} transform={toSvgMatrix(view)} fill="none" stroke={strokeColor} strokeOpacity={0.9} strokeWidth={Math.max(1, stroke.width * zoom)} strokeLinecap="round" strokeLinejoin="round" vectorEffect="non-scaling-stroke" />
      <path d={d} transform={toSvgMatrix(view)} fill="none" stroke={ACCENT} strokeWidth={1} vectorEffect="non-scaling-stroke" />
      {rubber && <path d={rubber} fill="none" stroke={ACCENT} strokeWidth={1} strokeDasharray="4 3" />}
      {draft.map(handlesFor)}
      {draft.map((a, i) => (
        <AnchorMark key={a.id} p={sp(view, a)} selected={i === draft.length - 1} type={a.type} start={i === 0} />
      ))}
      {canClose && <circle cx={sp(view, draft[0]).x} cy={sp(view, draft[0]).y} r={8} fill="none" stroke={ACCENT} strokeWidth={2} />}
      <circle cx={lp.x} cy={lp.y} r={1} fill={ACCENT} />
    </g>
  );
}

function SelectionLayer({ view }: { view: Matrix }) {
  const doc = useDocument((s) => s.doc);
  const ids = useSelection((s) => s.objectIds);
  const anchors = useSelection((s) => s.anchors);
  const tool = useTool((s) => s.active);
  const hoverId = useTool((s) => s.interaction.hoverObjectId);
  const hoverSeg = useTool((s) => s.interaction.hoverSegment);
  const objs = ids.map((id) => doc.objects[id]).filter(Boolean);
  const zoom = view[0];
  const hover = hoverId && !ids.includes(hoverId) ? doc.objects[hoverId] : null;

  if (tool === 'node') {
    const { anchors: va, handles } = visibleNodes(doc, ids, anchors);
    return (
      <g>
        {hover && <Outline o={hover} view={view} width={1} />}
        {objs.map((o) => (
          <Outline key={o.id} o={o} view={view} />
        ))}
        {handles.map((h) => (
          <HandleLine key={`${h.anchorId}-${h.which}`} from={sp(view, h.anchorPos)} to={sp(view, h.pos)} />
        ))}
        {va.map((a) => (
          <AnchorMark key={a.anchorId} p={sp(view, a.pos)} selected={a.selected} type={a.type} start={a.isStart} />
        ))}
        {hoverSeg && <circle cx={sp(view, hoverSeg.point).x} cy={sp(view, hoverSeg.point).y} r={3} fill="none" stroke={ACCENT} strokeWidth={1.5} />}
      </g>
    );
  }

  const showBox = tool === 'select' || tool === 'move' || tool === 'shape';
  const single = objs.length === 1 ? objs[0] : null;
  return (
    <g>
      {hover && (tool === 'select' || tool === 'move' || tool === 'fill' || tool === 'eyedropper' || tool === 'gradient') && <Outline o={hover} view={view} width={1.5} />}
      {objs.map((o) => (
        <Outline key={o.id} o={o} view={view} width={1} />
      ))}
      {showBox && single && <TransformBox o={single} view={view} zoom={zoom} />}
      {showBox && objs.length > 1 && <MultiBox view={view} ids={ids} />}
    </g>
  );
}

function TransformBox({ o, view, zoom }: { o: SceneObject; view: Matrix; zoom: number }) {
  const { corners } = orientedBox(o);
  const pts = corners.map((c) => sp(view, c));
  const handles = boxHandles(o, ROTATE_HANDLE_PX / zoom);
  const r = geometryBounds(o.geometry);
  const topMid = sp(view, { ...fromTransformPoint(o, localPoint(r, 0.5, 0)) });
  const rot = handles.find((h) => h.kind === 'rotate')!;
  const rp = sp(view, rot.pos);
  return (
    <g>
      <polygon points={pts.map((p) => `${p.x},${p.y}`).join(' ')} fill="none" stroke={ACCENT} strokeWidth={1} />
      <line x1={topMid.x} y1={topMid.y} x2={rp.x} y2={rp.y} stroke={ACCENT} strokeWidth={1} />
      <circle cx={rp.x} cy={rp.y} r={5} fill="#fff" stroke={ACCENT} strokeWidth={1.5} className="rotate-handle" />
      {handles
        .filter((h) => h.kind === 'scale')
        .map((h, i) => {
          const p = sp(view, h.pos);
          return <rect key={i} x={p.x - 4} y={p.y - 4} width={8} height={8} fill="#fff" stroke={ACCENT} strokeWidth={1.25} />;
        })}
    </g>
  );
}

function fromTransformPoint(o: SceneObject, p: Vec2): Vec2 {
  const m = fromTransform(o.transform);
  return { x: m[0] * p.x + m[2] * p.y + m[4], y: m[1] * p.x + m[3] * p.y + m[5] };
}

function MultiBox({ view, ids }: { view: Matrix; ids: string[] }) {
  const doc = useDocument((s) => s.doc);
  const b = selectionBounds(doc, ids);
  if (!b) return null;
  const a = sp(view, { x: b.minX, y: b.minY });
  const c = sp(view, { x: b.maxX, y: b.maxY });
  return <rect x={a.x} y={a.y} width={c.x - a.x} height={c.y - a.y} fill="none" stroke={ACCENT} strokeWidth={1} strokeDasharray="5 3" />;
}

function Transient({ view }: { view: Matrix }) {
  const marquee = useTool((s) => s.interaction.marquee);
  const shape = useTool((s) => s.interaction.shapePreview);
  const shapeOpts = useTool((s) => s.shape);
  const grad = useTool((s) => s.interaction.gradientLine);
  const out = [];
  if (marquee) {
    const a = sp(view, { x: marquee.minX, y: marquee.minY });
    const c = sp(view, { x: marquee.maxX, y: marquee.maxY });
    out.push(<rect key="m" x={a.x} y={a.y} width={c.x - a.x} height={c.y - a.y} fill="var(--accent-soft)" stroke={ACCENT} strokeWidth={1} strokeDasharray="4 2" />);
  }
  if (shape) {
    const w = shape.rect.maxX - shape.rect.minX;
    const h = shape.rect.maxY - shape.rect.minY;
    const g = buildShape(shape.kind, w, h, shapeOpts);
    const cx = (shape.rect.minX + shape.rect.maxX) / 2;
    const cy = (shape.rect.minY + shape.rect.maxY) / 2;
    const m = multiply(view, [1, 0, 0, 1, cx, cy]);
    out.push(<path key="s" d={toSvgPathData(g)} transform={toSvgMatrix(m)} fill="var(--accent-soft)" stroke={ACCENT} strokeWidth={1.25} vectorEffect="non-scaling-stroke" />);
    const label = sp(view, { x: shape.rect.maxX, y: shape.rect.maxY });
    out.push(
      <text key="t" x={label.x + 8} y={label.y + 16} className="overlay-label">
        {Math.round(Math.abs(w))} × {Math.round(Math.abs(h))}
      </text>,
    );
  }
  if (grad) {
    const a = sp(view, grad.from);
    const b = sp(view, grad.to);
    out.push(
      <g key="g">
        <line x1={a.x} y1={a.y} x2={b.x} y2={b.y} stroke="#fff" strokeWidth={3} />
        <line x1={a.x} y1={a.y} x2={b.x} y2={b.y} stroke={ACCENT} strokeWidth={1.5} />
        <circle cx={a.x} cy={a.y} r={5} fill="#fff" stroke={ACCENT} />
        <rect x={b.x - 5} y={b.y - 5} width={10} height={10} fill="#fff" stroke={ACCENT} />
      </g>,
    );
  }
  return <>{out}</>;
}

function BrushCursor({ view }: { view: Matrix }) {
  const tool = useTool((s) => s.active);
  const pos = useTool((s) => s.interaction.brushCursor);
  const size = useTool((s) => (tool === 'pencil' || tool === 'brush' || tool === 'eraser' ? s.brushes[tool].size : tool === 'reveal' ? s.revealBrush.size : 0));
  if (!pos || !size) return null;
  const p = sp(view, pos);
  const r = Math.max(1.5, (size * view[0]) / 2);
  return (
    <g>
      <circle cx={p.x} cy={p.y} r={r} fill="none" stroke="#000" strokeOpacity={0.6} strokeWidth={1.5} />
      <circle cx={p.x} cy={p.y} r={r} fill="none" stroke="#fff" strokeWidth={0.75} />
      <circle cx={p.x} cy={p.y} r={1} fill="#000" />
    </g>
  );
}

/** Picture tool: a frame around the picture with big corner handles (easy to grab with a finger). */
function PictureFrame({ view }: { view: Matrix }) {
  const box = useTool((s) => (s.active === 'picture' ? s.interaction.pictureBox : null));
  if (!box) return null;
  const a = sp(view, { x: box.x, y: box.y });
  const b = sp(view, { x: box.x + box.w, y: box.y + box.h });
  const pts = [a, { x: b.x, y: a.y }, b, { x: a.x, y: b.y }];
  return (
    <g className="picture-frame" pointerEvents="none">
      <rect x={a.x} y={a.y} width={b.x - a.x} height={b.y - a.y} fill="none" stroke="#000" strokeOpacity={0.35} strokeWidth={3} />
      <rect x={a.x} y={a.y} width={b.x - a.x} height={b.y - a.y} fill="none" stroke={ACCENT} strokeWidth={1.5} strokeDasharray="6 4" />
      {pts.map((p, i) => (
        <circle key={i} data-testid="picture-corner" cx={p.x} cy={p.y} r={9} fill="#fff" stroke={ACCENT} strokeWidth={3} />
      ))}
    </g>
  );
}

/** Steps tool: the line being drawn, in the colour and thickness it will have. */
function StepDraft({ view }: { view: Matrix }) {
  const pts = useTool((s) => s.interaction.stepDraft);
  const style = useTool((s) => s.steps);
  if (!pts || pts.length < 2) return null;
  const d = pts.map((p, i) => {
    const q = sp(view, p);
    return `${i ? 'L' : 'M'}${q.x.toFixed(1)} ${q.y.toFixed(1)}`;
  });
  return <path d={d.join('')} fill="none" stroke={style.lineColor} strokeWidth={Math.max(1.5, style.lineWidth * view[0])} strokeLinecap="round" strokeLinejoin="round" opacity={0.85} pointerEvents="none" />;
}

/** Where to put a shape's order number: its middle when that is inside the shape, else the middle of its line. */
function labelPoint(o: SceneObject): Vec2 {
  const b = worldBounds(o);
  const c = { x: (b.minX + b.maxX) / 2, y: (b.minY + b.maxY) / 2 };
  if (o.fill.kind !== 'none' && hitTestObject(o, c, { tolerance: 0 })) return c;
  const r = objectRings(o)[0];
  if (!r || r.pts.length === 0) return c;
  const half = r.length / 2;
  const i = Math.max(0, r.cum.findIndex((v) => v >= half));
  return r.pts[i] ?? c;
}

/** A line of line art: drawn by its stroke only, no fill. */
const isLineArt = (o: SceneObject) => o.fill.kind === 'none' && o.stroke.paint.kind !== 'none';

/** Drawing-order numbers on the shapes of the active animated layer (and pick mode progress). */
function OrderNumbers({ view }: { view: Matrix }) {
  const doc = useDocument((s) => s.doc);
  const activeId = useSelection((s) => s.activeLayerId);
  const pick = useUi((s) => s.orderPick);
  const show = useUi((s) => s.showOrderNumbers);
  const hover = useUi((s) => s.orderHover);
  const playing = useAnimation((s) => s.playing);
  const layer = doc.layers[pick?.layerId ?? activeId];
  if (!hasDrawAnim(layer) || !(show || pick) || !layer.visible || (playing && !pick)) return null;
  const order = drawOrder(doc, layer);
  const hovered = hover ? doc.objects[hover] : null;
  return (
    <g className="order-numbers" pointerEvents="none">
      {/* Drawing flow: line art is tinted, closed shapes in one colour and open lines in another. */}
      {!pick &&
        order.map((id) => {
          const o = doc.objects[id];
          if (!o || !isLineArt(o)) return null;
          return <Outline key={id} o={o} view={view} width={2} color={isOpenLine(o) ? FLOW_LINE : FLOW_SHAPE} />;
        })}
      {hovered && hovered.layerId === layer.id && <Outline o={hovered} view={view} width={2.5} />}
      {order.map((id, i) => {
        const o = doc.objects[id];
        if (!o) return null;
        const p = sp(view, labelPoint(o));
        const picked = pick ? pick.picked.includes(id) : true;
        const label = String(i + 1);
        const w = 8 + label.length * 7;
        const tint = isLineArt(o) ? (isOpenLine(o) ? FLOW_LINE : FLOW_SHAPE) : 'var(--accent)';
        return (
          <g key={id} transform={`translate(${p.x.toFixed(1)} ${p.y.toFixed(1)})`} opacity={picked ? 1 : 0.55}>
            <rect x={-w / 2} y={-9} width={w} height={18} rx={9} fill={picked ? tint : '#555'} stroke="#fff" strokeWidth={1.5} />
            <text x={0} y={4} textAnchor="middle" fontSize={11} fontWeight={700} fill="#fff" fontFamily="system-ui, sans-serif">
              {label}
            </text>
          </g>
        );
      })}
    </g>
  );
}

export function Overlay() {
  const zoom = useView((s) => s.zoom);
  const panX = useView((s) => s.panX);
  const panY = useView((s) => s.panY);
  const view: Matrix = [zoom, 0, 0, zoom, panX, panY];
  return (
    <svg className="overlay" width="100%" height="100%">
      <SelectionLayer view={view} />
      <PenPreview view={view} />
      <Transient view={view} />
      <BrushCursor view={view} />
      <StepDraft view={view} />
      <PictureFrame view={view} />
      <OrderNumbers view={view} />
    </svg>
  );
}
