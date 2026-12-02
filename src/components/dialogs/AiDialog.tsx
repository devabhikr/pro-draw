import { useState } from 'react';
import { useDocument } from '@/stores/hooks';
import { documentStore } from '@/stores/documentStore';
import { toast } from '@/stores/uiStore';
import * as cmd from '@/app/commands';
import { aiPrompt, AI_FIXES } from '@/services/aiPrompt';
import { Dialog, closeDialog } from './Dialogs';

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
  const prompt = aiPrompt(subject, { width: canvas.width, height: canvas.height });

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
      const doc = await cmd.importProjectText(answer, notes);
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
      <div className="new-dialog-actions">
        <button type="button" className={`btn ${copied ? '' : 'primary'}`} data-testid="ai-copy" onClick={() => void copyPrompt()}>
          {copied ? 'Copied ✓ Copy again' : 'Copy prompt'}
        </button>
      </div>
      <p className="note">
        Paste it into a free AI chat: Gemini, ChatGPT, Claude or Copilot. To copy your own picture, attach the picture too. Then copy the AI&apos;s answer (the code box has a Copy button).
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
