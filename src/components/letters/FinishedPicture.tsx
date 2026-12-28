import { memo, useEffect, useRef } from 'react';
import { PAGE_W } from '@/engine/letters/art';
import { drawFinished, FINISHED_H, partAt } from '@/engine/letters/draw';
import type { VideoItem } from '@/engine/letters/types';

/** One finished picture. With `onPart`, a tap on it tells which part was hit. */
export const FinishedPicture = memo(function FinishedPicture({ item, width, onPart }: { item: VideoItem; width: number; onPart?: (part: number | null) => void }) {
  const ref = useRef<HTMLCanvasElement>(null);
  const { picture, colours } = item;
  useEffect(() => {
    const c = ref.current?.getContext('2d');
    if (c) drawFinished(c, item, c.canvas.width / PAGE_W);
    // Only these two change how it looks.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [picture, colours, width]);
  const sharp = width * 2;
  return (
    <canvas
      ref={ref}
      className={onPart ? 'lv-pick' : undefined}
      data-testid={onPart ? 'letters-pick' : undefined}
      width={sharp}
      height={Math.round((sharp * FINISHED_H) / PAGE_W)}
      onClick={
        onPart &&
        ((e) => {
          const r = e.currentTarget.getBoundingClientRect();
          const k = PAGE_W / r.width;
          onPart(partAt(e.currentTarget.getContext('2d')!, item, (e.clientX - r.left) * k, (e.clientY - r.top) * k));
        })
      }
    />
  );
});
