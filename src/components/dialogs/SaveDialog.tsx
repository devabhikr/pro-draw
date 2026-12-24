import { useEffect, useState } from 'react';
import { useStore } from 'zustand';
import { useDocument } from '@/stores/hooks';
import { copyStore } from '@/stores/copyStore';
import { useDeviceName } from '@/hooks/useIsMobile';
import { Icon } from '../common/Icon';
import { closeDialog, Dialog } from './Dialogs';
import * as cmd from '@/app/commands';

/** Save button: saves in the browser, says so plainly, and offers a file copy. */
export function SaveDialog() {
  const [saved, setSaved] = useState<boolean | null>(null);
  const id = useDocument((s) => s.doc.id);
  const copiedAt = useStore(copyStore, (s) => s.copies[id]?.copiedAt);
  const changed = useDocument((s) => !!copiedAt && s.doc.updatedAt > copiedAt);
  const device = useDeviceName();
  useEffect(() => {
    void cmd.saveNow(true).then(setSaved);
    // Ask the browser not to clear our storage by itself when space is low.
    void navigator.storage?.persist?.().catch(() => false);
  }, []);
  return (
    <Dialog
      title="Save your work"
      footer={
        <button type="button" className="btn" onClick={closeDialog}>
          Done
        </button>
      }
    >
      {saved === null && <p className="save-line">Saving…</p>}
      {saved && (
        <p className="save-line ok" data-testid="save-ok">
          ✓ Saved in this browser.
        </p>
      )}
      {saved === false && <p className="save-line error">Could not save in this browser. Save a copy below now.</p>}
      <p className="save-warn">
        {saved && 'It is saved only here. '}If you clear the browser or lose this {device}, this work is gone. Save a copy to keep it safe.
      </p>
      <button type="button" className="btn primary save-copy" data-testid="save-copy" onClick={() => cmd.saveCopy()}>
        <Icon name="down" size={16} /> Save a copy to this {device}
      </button>
      <p className="muted small" data-testid="last-copy">
        {copiedAt ? `Last copy: ${new Date(copiedAt).toLocaleString()}.${changed ? ' You changed the picture after that.' : ''}` : 'No copy saved yet.'}
      </p>
      <p className="muted small">
        The copy goes to your downloads. To use it later, tap <b>Open</b>, then <b>Import project file</b>.
      </p>
    </Dialog>
  );
}
