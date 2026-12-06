/**
 * "Trace by outline colours": a separate button next to Trace image. The
 * picture (made by an AI picture maker with the prompt shown here) has a
 * different bright outline colour for every part; the colour sets the order
 * the parts are drawn and coloured in. The normal Trace dialog is not changed.
 */
import { useEffect, useMemo, useRef, useState } from "react";
import { useDocument, useSelection } from "@/stores/hooks";
import { toast } from "@/stores/uiStore";
import { DEFAULT_TRACE, type TraceOptions } from "@/engine/trace/trace";
import { keyHex, keyName, OUTLINE_KEYS, type OutlineKeyResult } from "@/engine/trace/outlineKey";
import { toSvgPathData } from "@/engine/paths/pathOps";
import { traceSource, type TraceSource } from "@/services/traceService";
import { addOutlineKeyTrace, runOutlineKeyTrace } from "@/services/outlineKeyService";
import { outlineKeyPrompt } from "@/services/outlineKeyPrompt";
import { IMPORT_ACCEPT } from "@/services/importService";
import { Slider } from "../common/Fields";
import { Dialog, closeDialog } from "./Dialogs";
import * as cmd from "@/app/commands";

export function OutlineKeyDialog() {
  const layerId = useSelection((s) => s.activeLayerId);
  const layer = useDocument((s) => s.doc.layers[layerId]);
  const isPicture = !!layer && (layer.type === "reference" || layer.type === "raster");
  const src = useMemo<TraceSource | null>(() => (isPicture ? traceSource(layerId) : null), [layerId, isPicture]);
  const [subject, setSubject] = useState("a happy cat");
  const [opts, setOpts] = useState<TraceOptions>({ ...DEFAULT_TRACE, mode: "cartoon" });
  const [result, setResult] = useState<OutlineKeyResult | null>(null);
  const [busy, setBusy] = useState(false);
  const [progress, setProgress] = useState(0);
  const [error, setError] = useState<string | null>(null);
  const [partColours, setPartColours] = useState(true);
  const [animate, setAnimate] = useState(true);
  const [hideSource, setHideSource] = useState(true);
  const [lineWidth, setLineWidthState] = useState(0);
  const widthTouched = useRef(false);
  const fileRef = useRef<HTMLInputElement>(null);
  const setLineWidth = (v: number) => {
    widthTouched.current = true;
    setLineWidthState(v);
  };

  useEffect(() => {
    if (!src) return;
    let alive = true;
    setBusy(true);
    setError(null);
    const t = setTimeout(() => {
      runOutlineKeyTrace(src, opts, (f) => alive && setProgress(f))
        .then((r) => {
          if (!alive || !r) return;
          setResult(r);
          if (!widthTouched.current && r.lines.length) {
            const ws = r.lines.map((l) => l.width).sort((a, b) => a - b);
            setLineWidthState(Math.max(2, Math.round(ws[Math.floor(ws.length / 2)] * 2) / 2));
          }
          setBusy(false);
        })
        .catch((e) => {
          if (!alive) return;
          setError((e as Error).message);
          setBusy(false);
        });
    }, 120);
    return () => {
      alive = false;
      clearTimeout(t);
    };
  }, [src, opts]);

  const copyPrompt = async () => {
    try {
      await navigator.clipboard.writeText(outlineKeyPrompt(subject));
      toast("Prompt copied. Paste it into an AI picture maker.", "success");
    } catch {
      toast("Could not copy. Long-press the prompt box, Select all, Copy.", "warning");
    }
  };

  const lines = result?.lines ?? [];
  const fills = result?.fills ?? [];
  const count = lines.length + fills.length;
  const colourParts = result?.parts.filter((p) => p.key < OUTLINE_KEYS.length).length ?? 0;
  const view = src ? { x: src.place.offset.x, y: src.place.offset.y, w: src.image.width * src.place.scale, h: src.image.height * src.place.scale } : null;

  const create = () => {
    if (!result || !count || !layerId) return;
    addOutlineKeyTrace(layerId, result, hideSource, animate, lineWidth);
    toast(`Created ${lines.length} lines and ${fills.length} colour shapes in ${result.parts.length} parts.${animate ? " Press Play: the parts draw in outline-colour order, then colour in the same order." : ""}`, "success");
    closeDialog();
  };

  return (
    <Dialog
      title="Trace by outline colours"
      wide
      footer={
        <>
          <button type="button" className="btn" onClick={closeDialog}>
            Cancel
          </button>
          <button type="button" className="btn primary" data-testid="outline-key-create" disabled={!src || busy || !count} onClick={create}>
            {busy ? `Tracing… ${Math.round(progress * 100)}%` : `Create ${count} shapes`}
          </button>
        </>
      }
    >
      <details className="new-more" open={!src}>
        <summary>1. Make the picture with AI</summary>
        <p className="note">
          Copy this prompt into a free AI picture maker (ChatGPT, Gemini, Copilot…). Every part gets its own bright outline colour. The colour is the drawing order:
        </p>
        <div className="outline-keys" aria-label="Outline colour order">
          {OUTLINE_KEYS.map((k, i) => (
            <span key={k.name} className="outline-key">
              <i style={{ background: k.hex }} /> {i + 1} {k.name}
            </span>
          ))}
          <span className="outline-key">
            <i style={{ background: keyHex(OUTLINE_KEYS.length) }} /> last: Black details
          </span>
        </div>
        <label className="field">
          <span className="field-label">What to draw</span>
          <input value={subject} onChange={(e) => setSubject(e.target.value)} data-testid="outline-key-subject" />
        </label>
        <textarea className="outline-key-prompt" readOnly rows={5} value={outlineKeyPrompt(subject)} data-testid="outline-key-prompt" />
        <button type="button" className="btn" onClick={() => void copyPrompt()}>
          Copy prompt
        </button>
      </details>
      <p className="note">
        2. Save the AI picture, then{" "}
        <button type="button" className="btn primary" data-testid="outline-key-pick" onClick={() => fileRef.current?.click()}>
          Pick the AI picture
        </button>
        {src ? " (or use the picture already open)." : "."}
      </p>
      <input
        ref={fileRef}
        type="file"
        accept={IMPORT_ACCEPT}
        hidden
        data-testid="outline-key-input"
        onChange={(e) => {
          const f = e.target.files?.[0];
          e.target.value = "";
          if (f) void cmd.outlineKeyPictureFile(f);
        }}
      />
      {src && (
        <div className="trace-layout">
          <div className="trace-preview" aria-label="Trace preview">
            {view && (
              <svg viewBox={`${view.x} ${view.y} ${view.w} ${view.h}`} preserveAspectRatio="xMidYMid meet">
                <rect x={view.x} y={view.y} width={view.w} height={view.h} fill="#fff" />
                {fills.map((s, i) => (
                  <path key={i} d={toSvgPathData({ anchors: s.outer, closed: true, holes: s.holes })} fill={s.color} />
                ))}
                {lines.map((l, i) => (
                  <path
                    key={`l${i}`}
                    d={toSvgPathData({ anchors: l.anchors, closed: l.closed })}
                    fill="none"
                    stroke={partColours ? keyHex(result!.lineKeys[i]) : l.color}
                    strokeWidth={lineWidth > 0 ? lineWidth : l.width}
                    strokeLinecap="round"
                    strokeLinejoin="round"
                  />
                ))}
              </svg>
            )}
            <div className="trace-stats">{busy ? "Tracing…" : error ? "" : `${result?.parts.length ?? 0} parts · ${lines.length} lines · ${fills.length} colours`}</div>
          </div>
          <div className="trace-controls">
            {error && <p className="error">{error}</p>}
            {result && !busy && (
              <>
                <p className="note">3. Check the parts. They are drawn in this order, then coloured in the same order:</p>
                <ol className="outline-parts" data-testid="outline-key-parts">
                  {result.parts.map((p) => (
                    <li key={p.key}>
                      <i style={{ background: keyHex(p.key) }} /> {keyName(p.key)}: {p.lines} line{p.lines === 1 ? "" : "s"}, {p.fills} colour{p.fills === 1 ? "" : "s"}
                    </li>
                  ))}
                </ol>
                {colourParts === 0 && <p className="note warn">No outline colours found. Make the picture with the prompt above, or use the normal Trace button.</p>}
              </>
            )}
            <label className="check">
              <input type="checkbox" checked={partColours} onChange={(e) => setPartColours(e.target.checked)} /> Show part colours on the lines (preview only; the video lines are black)
            </label>
            <Slider label={lineWidth > 0 ? "Line thickness" : "Line thickness (as in picture)"} suffix={lineWidth > 0 ? " px" : ""} min={0} max={40} step={0.5} value={lineWidth} onChange={setLineWidth} />
            <Slider label="Ignore specks" suffix=" px²" min={0} max={400} value={opts.noise} onChange={(v) => setOpts((o) => ({ ...o, noise: v }))} />
            <Slider label="Colours" min={2} max={24} value={opts.colors} onChange={(v) => setOpts((o) => ({ ...o, colors: v }))} />
            <Slider label="Smoothing" suffix="%" min={0} max={100} value={Math.round(opts.smoothing * 100)} onChange={(v) => setOpts((o) => ({ ...o, smoothing: v / 100 }))} />
            <label className="check">
              <input type="checkbox" checked={animate} onChange={(e) => setAnimate(e.target.checked)} /> Animate: draw part by part, then colour part by part
            </label>
            <label className="check">
              <input type="checkbox" checked={hideSource} onChange={(e) => setHideSource(e.target.checked)} /> Hide the AI picture afterwards
            </label>
          </div>
        </div>
      )}
    </Dialog>
  );
}
