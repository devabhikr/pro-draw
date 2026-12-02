import { useRef, useState } from 'react';
import type { ProjectDocument } from '@/types/document';
import { useDocument } from '@/stores/hooks';
import { pictureBox, type Picture } from '@/services/aiParts';
import { createLayer } from '@/services/projectService';
import { IMPORT_ACCEPT } from '@/services/importService';
import { worldBounds } from '@/engine/selection/geometry';
import { documentStore } from '@/stores/documentStore';
import { toast } from '@/stores/uiStore';
import * as cmd from '@/app/commands';
import { aiPrompt, AI_FIXES } from '@/services/aiPrompt';
import { Dialog, closeDialog } from './Dialogs';

interface PickedPicture {
  file: File;
  url: string;
  bitmap: ImageBitmap;
  /** Small copy of the pixels, to read colours from. */
  small: Picture;
}

async function readPicture(file: File): Promise<PickedPicture> {
  const bitmap = await createImageBitmap(file);
  const f = Math.min(1, 480 / Math.max(bitmap.width, bitmap.height));
  const c = document.createElement('canvas');
  c.width = Math.max(1, Math.round(bitmap.width * f));
  c.height = Math.max(1, Math.round(bitmap.height * f));
  const ctx = c.getContext('2d', { willReadFrequently: true })!;
  ctx.drawImage(bitmap, 0, 0, c.width, c.height);
  const small = ctx.getImageData(0, 0, c.width, c.height);
  return { file, url: URL.createObjectURL(file), bitmap, small: { data: small.data, width: small.width, height: small.height } };
}

/** The picture laid under the AI drawing (same box), as a hidden sketch layer. */
function guideFor(pic: PickedPicture) {
  return (doc: ProjectDocument) => {
    const pb = pictureBox(pic.small);
    const objs = Object.values(doc.objects);
    if (!pb || !objs.length) return null;
    const bs = objs.map(worldBounds);
    const db = { minX: Math.min(...bs.map((b) => b.minX)), minY: Math.min(...bs.map((b) => b.minY)), maxX: Math.max(...bs.map((b) => b.maxX)), maxY: Math.max(...bs.map((b) => b.maxY)) };
    const k = pic.bitmap.width / pic.small.width;
    const c = document.createElement('canvas');
    c.width = doc.canvas.width;
    c.height = doc.canvas.height;
    c.getContext('2d')!.drawImage(pic.bitmap, pb.minX * k, pb.minY * k, (pb.maxX - pb.minX + 1) * k, (pb.maxY - pb.minY + 1) * k, db.minX, db.minY, db.maxX - db.minX, db.maxY - db.minY);
    const layer = { ...createLayer('Sketch – your picture', 'reference'), assetId: null, guide: true, visible: false, opacity: 0.45, locked: true };
    return { layer, png: c.toDataURL('image/png') };
  };
}

/**
 * Draw with AI: copy a prompt into a free AI chat, paste its JSON answer back,
 * and the drawing opens ready to play (lines with the hand and marker, then colours).
 */
export function AiDialog() {
  const canvas = useDocument((s) => s.doc.canvas);
  const [subject, setSubject] = useState('a happy cat');
  const [answer, setAnswer] = useState('');
  const [error, setError] = useState<string | null>(null);
  const [copied, setCopied] = useState(false);
  const [busy, setBusy] = useState(false);
  const [picture, setPicture] = useState<PickedPicture | null>(null);
  const fileRef = useRef<HTMLInputElement>(null);
  const prompt = aiPrompt(subject, { picture: !!picture });
  const pick = async (file: File | undefined) => {
    if (!file) return;
    try {
      setPicture(await readPicture(file));
      setCopied(false);
      if (subject === 'a happy cat') setSubject(file.name.replace(/\.[^.]+$/, '').replace(/[_-]+/g, ' ').slice(0, 40) || 'my picture');
    } catch {
      toast('Could not read that picture. Try a PNG or JPG.', 'warning');
    }
  };
  const traceHere = async () => {
    if (!picture) return;
    closeDialog();
    await cmd.tracePictureFile(picture.file);
  };

  const copy = async (text: string) => {
    try {
      await navigator.clipboard.writeText(text);
      return true;
    } catch {
      return false;
    }
  };
  const copyPrompt = async () => {
    if (await copy(prompt)) {
      setCopied(true);
      toast('Prompt copied. Paste it into the AI chat.', 'success');
    } else {
      toast('Could not copy. Open "See the prompt" and copy it by hand.', 'warning');
    }
  };
  const paste = async () => {
    try {
      const t = await navigator.clipboard.readText();
      if (t) setAnswer(t);
    } catch {
      toast('Could not read the clipboard. Long-press the box and choose Paste.', 'warning');
    }
  };
  const open = async () => {
    if (!answer.trim()) {
      setError('Paste the AI answer first.');
      return;
    }
    setBusy(true);
    setError(null);
    try {
      const s = documentStore.getState();
      if (s.revision !== s.savedRevision) await cmd.saveNow(true);
      const notes: string[] = [];
      const doc = await cmd.importProjectText(answer, notes, { page: canvas, picture: picture?.small, guide: picture ? guideFor(picture) : undefined });
      await cmd.saveNow(true);
      closeDialog();
      toast(`Opened "${doc.name}". Press Play to watch it.`, 'success');
      if (notes.length) toast(`Fixed: ${notes.join('; ')}.`, 'info');
    } catch (e) {
      setError(`${(e as Error).message} Ask the AI: "Send the whole JSON again, in one code block."`);
    } finally {
      setBusy(false);
    }
  };

  return (
    <Dialog
      title="Draw with AI"
      footer={
        <>
          <div className="tb-spacer" />
          <button type="button" className="btn" onClick={closeDialog}>
            Cancel
          </button>
          <button type="button" className="btn primary" data-testid="ai-open" disabled={busy} onClick={() => void open()}>
            Open drawing
          </button>
        </>
      }
    >
      <p className="ai-step">
        <b>1.</b> What should the AI draw?
      </p>
      <label className="field">
        <input value={subject} data-testid="ai-subject" onChange={(e) => (setSubject(e.target.value), setCopied(false))} placeholder="a happy cat" />
      </label>
      <div className="ai-picture">
        {picture && <img src={picture.url} alt="" />}
        <div>
          <button type="button" className="btn small" data-testid="ai-picture" onClick={() => fileRef.current?.click()}>
            {picture ? 'Change picture' : 'Add your picture (best)'}
          </button>
          <input ref={fileRef} type="file" accept={IMPORT_ACCEPT} hidden data-testid="ai-picture-file" onChange={(e) => (void pick(e.target.files?.[0]), (e.target.value = ''))} />
          <p className="note">
            {picture
              ? 'Attach this same picture in the AI chat. The app takes the colours from it and keeps it as a hidden sketch to check against.'
              : 'Copying a picture? Add it here too: the colours come out right.'}
          </p>
          {picture && (
            <button type="button" className="btn small primary" data-testid="ai-trace-here" onClick={() => void traceHere()} title="No AI needed: the app traces your picture itself, with exact shapes and colours">
              Or trace it here, no AI (most exact)
            </button>
          )}
        </div>
      </div>
      <div className="new-dialog-actions">
        <button type="button" className={`btn ${copied ? '' : 'primary'}`} data-testid="ai-copy" onClick={() => void copyPrompt()}>
          {copied ? 'Copied ✓ Copy again' : 'Copy prompt'}
        </button>
      </div>
      <p className="note">
        Paste it into a free AI chat: Gemini, ChatGPT, Claude or Copilot.{picture ? ' Attach your picture in the chat too.' : ''} Then copy the AI&apos;s answer (the code box has a Copy button).
      </p>
      <details className="new-more">
        <summary>See the prompt</summary>
        <textarea className="ai-text" readOnly value={prompt} rows={8} onFocus={(e) => e.currentTarget.select()} />
      </details>
      <p className="ai-step">
        <b>2.</b> Paste the AI&apos;s answer here
      </p>
      <textarea className="ai-text" data-testid="ai-answer" rows={6} value={answer} placeholder='{ "prodraw": "ai-drawing", … }' onChange={(e) => (setAnswer(e.target.value), setError(null))} />
      <div className="row">
        <button type="button" className="btn small" onClick={() => void paste()}>
          Paste
        </button>
        <button type="button" className="btn small" disabled={!answer} onClick={() => setAnswer('')}>
          Clear
        </button>
      </div>
      {error && <p className="error ai-error">{error}</p>}
      <details className="new-more">
        <summary>Drawing looks wrong? Tell the AI…</summary>
        {AI_FIXES.map((f) => (
          <button key={f} type="button" className="ai-fix" title="Copy" onClick={() => void copy(f).then((ok) => ok && toast('Copied', 'success'))}>
            {f}
          </button>
        ))}
      </details>
    </Dialog>
  );
}
