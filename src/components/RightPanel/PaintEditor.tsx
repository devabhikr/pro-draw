/** Editor for a Paint value: none / solid / linear / radial / pattern (texture and image fills come later). */
import type { GradientStop, Paint } from '@/types/document';
import { colorOfPaint } from '@/stores/toolStore';
import { ColorField, NumberField, Select, IconButton } from '../common/Fields';
import { PATTERN_NAMES } from '@/engine/rendering/paint';

type Kind = 'none' | 'solid' | 'linear' | 'radial' | 'pattern' | 'texture' | 'image';

function convert(p: Paint, kind: Kind, secondary: string): Paint {
  const base = colorOfPaint(p, '#ffcc4d');
  const stops: GradientStop[] =
    p.kind === 'linear' || p.kind === 'radial'
      ? p.stops
      : [
          { offset: 0, color: base, opacity: 1 },
          { offset: 1, color: secondary, opacity: 1 },
        ];
  switch (kind) {
    case 'none':
      return { kind: 'none' };
    case 'solid':
      return { kind: 'solid', color: base };
    case 'linear':
      return { kind: 'linear', stops, x1: 0, y1: 0.5, x2: 1, y2: 0.5 };
    case 'radial':
      return { kind: 'radial', stops, cx: 0.5, cy: 0.5, r: 0.5 };
    case 'pattern':
      return p.kind === 'pattern' ? p : { kind: 'pattern', pattern: 'dots', color: base, background: secondary === base ? '#ffffff' : secondary, scale: 1, rotation: 0 };
    default:
      return p;
  }
}

/** Angle of a linear gradient in degrees (0 = left → right). */
const angleOf = (p: Extract<Paint, { kind: 'linear' }>) => Math.round((Math.atan2(p.y2 - p.y1, p.x2 - p.x1) * 180) / Math.PI);

function withAngle(p: Extract<Paint, { kind: 'linear' }>, deg: number): Paint {
  const r = (deg * Math.PI) / 180;
  const dx = Math.cos(r) / 2;
  const dy = Math.sin(r) / 2;
  return { ...p, x1: 0.5 - dx, y1: 0.5 - dy, x2: 0.5 + dx, y2: 0.5 + dy };
}

export function PaintEditor({ paint, onChange, onLive, secondary, allowGradient = true }: { paint: Paint; onChange: (p: Paint) => void; onLive: (p: Paint) => void; secondary: string; allowGradient?: boolean }) {
  const kinds: { value: Kind; label: string; disabled?: boolean }[] = [
    { value: 'none', label: 'None' },
    { value: 'solid', label: 'Solid colour' },
    ...(allowGradient
      ? [
          { value: 'linear' as Kind, label: 'Linear gradient' },
          { value: 'radial' as Kind, label: 'Radial gradient' },
          { value: 'pattern' as Kind, label: 'Pattern' },
          { value: 'texture' as Kind, label: 'Texture (coming later)', disabled: true },
          { value: 'image' as Kind, label: 'Image fill (coming later)', disabled: true },
        ]
      : []),
  ];
  return (
    <div className="paint-editor">
      <Select value={paint.kind as Kind} options={kinds} onChange={(k) => onChange(convert(paint, k, secondary))} />
      {paint.kind === 'solid' && <ColorField value={paint.color} onChange={(c) => onLive({ ...paint, color: c })} />}
      {paint.kind === 'pattern' && (
        <>
          <Select value={paint.pattern} options={PATTERN_NAMES.map((n) => ({ value: n, label: n[0].toUpperCase() + n.slice(1) }))} onChange={(n) => onChange({ ...paint, pattern: n })} />
          <div className="stop-row" title="Pattern colour, then background colour">
            <ColorField value={paint.color} onChange={(c) => onLive({ ...paint, color: c })} />
            <ColorField value={paint.background} onChange={(c) => onLive({ ...paint, background: c })} />
          </div>
          <div className="row">
            <NumberField label="Size" value={Math.round(paint.scale * 100)} min={10} max={1000} suffix="%" precision={0} onChange={(v) => onChange({ ...paint, scale: v / 100 })} />
            <NumberField label="Angle" value={paint.rotation} suffix="°" precision={0} onChange={(v) => onChange({ ...paint, rotation: v })} />
          </div>
        </>
      )}
      {(paint.kind === 'linear' || paint.kind === 'radial') && (
        <>
          <div className="gradient-bar" style={{ background: `linear-gradient(90deg, ${paint.stops.map((s) => `${s.color} ${s.offset * 100}%`).join(', ')})` }} />
          {paint.stops.map((s, i) => (
            <div className="stop-row" key={i}>
              <ColorField value={s.color} onChange={(c) => onLive({ ...paint, stops: paint.stops.map((x, j) => (j === i ? { ...x, color: c } : x)) })} />
              <NumberField value={Math.round(s.offset * 100)} min={0} max={100} suffix="%" precision={0} onChange={(v) => onChange({ ...paint, stops: paint.stops.map((x, j) => (j === i ? { ...x, offset: v / 100 } : x)).sort((a, b) => a.offset - b.offset) })} />
              <IconButton icon="trash" title="Remove stop" disabled={paint.stops.length <= 2} onClick={() => onChange({ ...paint, stops: paint.stops.filter((_, j) => j !== i) })} />
            </div>
          ))}
          <div className="row">
            <button
              type="button"
              className="btn small"
              onClick={() => {
                const last = paint.stops[paint.stops.length - 1];
                const prev = paint.stops[paint.stops.length - 2] ?? last;
                const offset = (last.offset + prev.offset) / 2;
                const stops = [...paint.stops, { offset, color: last.color, opacity: 1 }].sort((a, b) => a.offset - b.offset);
                onChange({ ...paint, stops });
              }}
            >
              + Stop
            </button>
            {paint.kind === 'linear' && <NumberField label="Angle" value={angleOf(paint)} suffix="°" precision={0} onChange={(v) => onChange(withAngle(paint, v))} />}
            {paint.kind === 'radial' && <NumberField label="Radius" value={Math.round(paint.r * 100)} suffix="%" min={1} precision={0} onChange={(v) => onChange({ ...paint, r: v / 100 })} />}
          </div>
        </>
      )}
    </div>
  );
}
