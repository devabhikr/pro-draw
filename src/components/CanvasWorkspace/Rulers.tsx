/** Top and left rulers in document units, drawn on canvas for speed. */
import { useEffect, useRef } from 'react';
import { useView } from '@/stores/hooks';

function niceStep(zoom: number): number {
  const target = 60 / zoom; // ~60px between labelled ticks
  const pow = 10 ** Math.floor(Math.log10(target));
  for (const m of [1, 2, 5, 10]) if (pow * m >= target) return pow * m;
  return pow * 10;
}

function RulerCanvas({ axis }: { axis: 'x' | 'y' }) {
  const ref = useRef<HTMLCanvasElement>(null);
  const zoom = useView((s) => s.zoom);
  const pan = useView((s) => (axis === 'x' ? s.panX : s.panY));
  const length = useView((s) => (axis === 'x' ? s.viewportW : s.viewportH));

  useEffect(() => {
    const c = ref.current;
    if (!c) return;
    const dpr = window.devicePixelRatio || 1;
    const thick = 20;
    const w = axis === 'x' ? length : thick;
    const h = axis === 'x' ? thick : length;
    c.width = Math.max(1, Math.round(w * dpr));
    c.height = Math.max(1, Math.round(h * dpr));
    c.style.width = `${w}px`;
    c.style.height = `${h}px`;
    const ctx = c.getContext('2d');
    if (!ctx) return;
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    const styles = getComputedStyle(document.documentElement);
    ctx.fillStyle = styles.getPropertyValue('--panel-2').trim() || '#25262c';
    ctx.fillRect(0, 0, w, h);
    ctx.strokeStyle = styles.getPropertyValue('--text-3').trim() || '#777';
    ctx.fillStyle = styles.getPropertyValue('--text-2').trim() || '#aaa';
    ctx.font = '9px system-ui, sans-serif';
    ctx.lineWidth = 1;
    const step = niceStep(zoom);
    const minor = step / 10;
    const start = Math.floor(-pan / zoom / minor) * minor;
    const end = (length - pan) / zoom;
    ctx.beginPath();
    for (let v = start; v <= end; v += minor) {
      const s = Math.round(v * zoom + pan) + 0.5;
      const isMajor = Math.abs(v / step - Math.round(v / step)) < 1e-6;
      const isHalf = !isMajor && Math.abs((v / step) * 2 - Math.round((v / step) * 2)) < 1e-6;
      const len = isMajor ? thick : isHalf ? 8 : 4;
      if (axis === 'x') {
        ctx.moveTo(s, thick);
        ctx.lineTo(s, thick - len);
      } else {
        ctx.moveTo(thick, s);
        ctx.lineTo(thick - len, s);
      }
      if (isMajor) {
        const label = String(Math.round(v));
        if (axis === 'x') ctx.fillText(label, s + 3, 9);
        else {
          ctx.save();
          ctx.translate(9, s + 3);
          ctx.rotate(-Math.PI / 2);
          ctx.fillText(label, 0, 0);
          ctx.restore();
        }
      }
    }
    ctx.stroke();
  }, [zoom, pan, length, axis]);

  return <canvas ref={ref} className={`ruler ruler-${axis}`} />;
}

export function Rulers() {
  return (
    <>
      <div className="ruler-corner" />
      <RulerCanvas axis="x" />
      <RulerCanvas axis="y" />
    </>
  );
}
