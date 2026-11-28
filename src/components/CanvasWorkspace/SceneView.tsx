/**
 * Live SVG renderer for the document. Each layer is its own <svg> stacked in
 * the artboard (so raster <canvas> layers can be interleaved in Phase 5), and
 * each object is a memoized component subscribed only to its own entity —
 * editing one shape re-renders only that shape.
 */
import { memo } from 'react';
import type { Paint } from '@/types/document';
import { useDocument } from '@/stores/hooks';
import { fromTransform, toSvgMatrix } from '@/engine/math/matrix';
import { toSvgPathData } from '@/engine/paths/pathOps';
import { paintRef, paintServerId } from '@/engine/rendering/paint';

function GradientDef({ paint, id }: { paint: Paint; id: string }) {
  if (paint.kind === 'linear')
    return (
      <linearGradient id={id} x1={paint.x1} y1={paint.y1} x2={paint.x2} y2={paint.y2}>
        {paint.stops.map((s, i) => (
          <stop key={i} offset={s.offset} stopColor={s.color} stopOpacity={s.opacity} />
        ))}
      </linearGradient>
    );
  if (paint.kind === 'radial')
    return (
      <radialGradient id={id} cx={paint.cx} cy={paint.cy} r={paint.r}>
        {paint.stops.map((s, i) => (
          <stop key={i} offset={s.offset} stopColor={s.color} stopOpacity={s.opacity} />
        ))}
      </radialGradient>
    );
  return null;
}

export const ObjectView = memo(function ObjectView({ id }: { id: string }) {
  const o = useDocument((s) => s.doc.objects[id]);
  if (!o || !o.visible) return null;
  const fill = paintRef(o.fill, o.id, 'fill');
  const stroke = paintRef(o.stroke.paint, o.id, 'stroke');
  const hasDefs = o.fill.kind === 'linear' || o.fill.kind === 'radial' || o.stroke.paint.kind === 'linear' || o.stroke.paint.kind === 'radial';
  return (
    <>
      {hasDefs && (
        <defs>
          <GradientDef paint={o.fill} id={paintServerId(o.id, 'fill')} />
          <GradientDef paint={o.stroke.paint} id={paintServerId(o.id, 'stroke')} />
        </defs>
      )}
      <path
        data-id={o.id}
        d={toSvgPathData(o.geometry)}
        transform={toSvgMatrix(fromTransform(o.transform))}
        fill={fill.value}
        fillOpacity={fill.opacity}
        fillRule={o.fillRule}
        stroke={stroke.value}
        strokeOpacity={stroke.opacity}
        strokeWidth={o.stroke.width}
        strokeLinecap={o.stroke.cap}
        strokeLinejoin={o.stroke.join}
        strokeDasharray={o.stroke.dash?.join(' ')}
        opacity={o.opacity}
      />
    </>
  );
});

const LayerView = memo(function LayerView({ id, width, height }: { id: string; width: number; height: number }) {
  const layer = useDocument((s) => s.doc.layers[id]);
  if (!layer || layer.type !== 'vector') return null;
  return (
    <svg
      className="layer-svg"
      data-layer={id}
      viewBox={`0 0 ${width} ${height}`}
      preserveAspectRatio="none"
      overflow="visible"
      style={{ opacity: layer.opacity, display: layer.visible ? undefined : 'none', mixBlendMode: layer.blendMode === 'normal' ? undefined : layer.blendMode }}
    >
      {layer.objectIds.map((oid) => (
        <ObjectView key={oid} id={oid} />
      ))}
    </svg>
  );
});

export function SceneView() {
  const order = useDocument((s) => s.doc.layerOrder);
  const width = useDocument((s) => s.doc.canvas.width);
  const height = useDocument((s) => s.doc.canvas.height);
  return (
    <>
      {order.map((id) => (
        <LayerView key={id} id={id} width={width} height={height} />
      ))}
    </>
  );
}
