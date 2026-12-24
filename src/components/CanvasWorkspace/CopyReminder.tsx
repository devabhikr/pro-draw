import { useEffect, useState } from 'react';
import { useStore } from 'zustand';
import { useAnimation, useDocument } from '@/stores/hooks';
import { copyStore, needsCopy, remindLater } from '@/stores/copyStore';
import { useDeviceName } from '@/hooks/useIsMobile';
import * as cmd from '@/app/commands';

/** Strip above the picture: this work is only in the browser, save a copy. */
export function CopyReminder() {
  const id = useDocument((s) => s.doc.id);
  const createdAt = useDocument((s) => s.doc.createdAt);
  const updatedAt = useDocument((s) => s.doc.updatedAt);
  const empty = useDocument((s) => !Object.keys(s.doc.objects).length && !s.doc.layerOrder.some((l) => s.doc.layers[l].type !== 'vector'));
  const rec = useStore(copyStore, (s) => s.copies[id]);
  const playing = useAnimation((s) => s.playing);
  const device = useDeviceName();
  const [now, setNow] = useState(Date.now);
  useEffect(() => {
    const t = setInterval(() => setNow(Date.now()), 30_000);
    return () => clearInterval(t);
  }, []);
  if (playing || !needsCopy({ createdAt, updatedAt, empty }, rec, now)) return null;
  return (
    <div className="copy-reminder" role="status" data-testid="copy-reminder">
      <span>
        {rec?.copiedAt ? 'Your new changes are saved only in this browser.' : 'This picture is saved only in this browser.'} Clearing the browser deletes it.
      </span>
      <div className="row">
        <button type="button" className="btn small primary" onClick={() => cmd.saveCopy()}>
          Save a copy to this {device}
        </button>
        <button type="button" className="btn small" onClick={() => remindLater(id)}>
          Later
        </button>
      </div>
    </div>
  );
}
