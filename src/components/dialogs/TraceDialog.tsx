/**
 * Auto-trace dialog: live preview of the traced shapes (computed in a Web
 * Worker as settings change), then "Create shapes" adds them as editable paths
 * on a new vector layer above the source image.
 */
import { useEffect, useMemo, useRef, useState } from "react";
import { useAllTools, useDocument, useSelection } from "@/stores/hooks";
import { outlinesFromStart } from "@/engine/theme/style";
import { toast } from "@/stores/uiStore";
import { documentStore } from "@/stores/documentStore";
import {
  DEFAULT_TRACE,
  type TracedShape,
  type TraceOptions,
} from "@/engine/trace/trace";
import { toSvgPathData } from "@/engine/paths/pathOps";
import {
  addCartoonTrace,
  addTracedShapes,
  runTrace,
  traceSource,
  type TraceOutput,
  type TraceResult,
  type TraceSource,
} from "@/services/traceService";
import { ColorField, Select, Slider } from "../common/Fields";
import { Dialog, closeDialog } from "./Dialogs";
import * as cmd from "@/app/commands";

const shapeData = (s: TracedShape) =>
  toSvgPathData({ anchors: s.outer, closed: true, holes: s.holes });

const MODES: { mode: TraceOptions["mode"]; label: string; title: string; patch: Partial<TraceOptions> }[] = [
  { mode: "cartoon", label: "Cartoon", title: "Black outlines become smooth lines, areas become colours. Best for clean cartoons and colouring pages.", patch: { threshold: 90, colors: 12 } },
  { mode: "colors", label: "Colours", title: "One shape per colour area: for pictures without outlines", patch: { colors: 8 } },
  { mode: "shapes", label: "Line art", title: "Each dark line becomes one line along its middle", patch: { threshold: 128 } },
  { mode: "edges", label: "Edges", title: "Edges of the picture", patch: { threshold: 40, levels: 1 } },
];

export function TraceDialog() {
  const layerId = useSelection((s) => s.activeLayerId);
  const layer = useDocument((s) => s.doc.layers[layerId]);
  const all = useAllTools();
  const [opts, setOpts] = useState<TraceOptions>(DEFAULT_TRACE);
  const [out, setOut] = useState<TraceOutput>({
    colorMode: "image",
    color: "#1d1d24",
    strokeOnly: false,
  });
  const [hideSource, setHideSource] = useState(true);
  const [animate, setAnimate] = useState(true);
  const [result, setResult] = useState<TraceResult | null>(null);
  const shapes = result?.fills ?? null;
  const lines = result?.lines ?? [];
  const cartoon = opts.mode === "cartoon";
  /** Cartoon and line art (one line mode) give centre-line strokes. */
  const lineMode = cartoon || (opts.mode === "shapes" && opts.centerline !== false) || (opts.mode === "colors" && !!result?.outlined);
  /** 0 = each line as thick as in the picture. */
  const [lineWidth, setLineWidthState] = useState(0);
  /** Until the slider is moved, every line gets one even width: the typical line width in the picture. */
  const widthTouched = useRef(false);
  const setLineWidth = (v: number) => {
    widthTouched.current = true;
    setLineWidthState(v);
  };
  const [busy, setBusy] = useState(false);
  const [progress, setProgress] = useState(0);
  const [error, setError] = useState<string | null>(null);
  const src = useMemo<TraceSource | null>(
    () => (layerId ? traceSource(layerId) : null),
    [layerId],
  );
  const set = (p: Partial<TraceOptions>) => setOpts((o) => ({ ...o, ...p }));

  useEffect(() => {
    if (!src) return;
    let alive = true;
    setBusy(true);
    setError(null);
    const t = setTimeout(() => {
      runTrace(src, opts, (f) => alive && setProgress(f))
        .then((r) => {
          if (!alive || !r) return;
          setResult(r);
          if (!widthTouched.current && r.lines.length) {
            const ws = r.lines.map((l) => l.width).sort((a, b) => a - b);
            setLineWidthState(r.mixedWidths ? 0 : Math.max(2, Math.round(ws[Math.floor(ws.length / 2)] * 2) / 2));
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

  const nodes =
    (shapes?.reduce(
      (n, s) => n + s.outer.length + s.holes.reduce((m, h) => m + h.length, 0),
      0,
    ) ?? 0) + lines.reduce((n, l) => n + l.anchors.length, 0);
  const count = (shapes?.length ?? 0) + lines.length;
  const view = src
    ? {
        x: src.place.offset.x,
        y: src.place.offset.y,
        w: src.image.width * src.place.scale,
        h: src.image.height * src.place.scale,
      }
    : null;

  const create = () => {
    if (!result || !count || !layerId) return;
    if (lineMode) {
      addCartoonTrace(layerId, result, hideSource, animate ? (d, ids) => cmd.withCartoonAnim(d, ids.lines, ids.colours) : undefined, lineWidth);
      toast(
        shapes?.length
          ? `Created ${lines.length} lines and ${shapes.length} colour shapes on two layers (Lines on top, Colours below).${animate ? (outlinesFromStart(documentStore.getState().doc) ? " Press Play: the lines are there, then the colours fill in." : " Press Play: lines draw first, then the colours.") : ""}`
          : `Created ${lines.length} lines on a Lines layer.${animate ? " Press Play to watch them draw." : ""} Change "Line thickness" in the right panel any time.`,
        "success",
      );
      closeDialog();
      return;
    }
    if (!shapes?.length) return;
    // One undo step: shapes, hidden source and (optionally) the animation.
    const newLayer = addTracedShapes(layerId, shapes, out, hideSource, animate ? (d, id) => cmd.withDrawAnim(d, id) : undefined);
    toast(
      `Created ${shapes.length} editable shape${shapes.length === 1 ? "" : "s"} (${nodes} nodes) on a new layer.${newLayer && animate ? " Press Play to watch it draw and colour itself." : ""}`,
      "success",
    );
    closeDialog();
  };

  return (
    <Dialog
      title={`Trace image${layer ? ` — ${layer.name}` : ""}`}
      wide
      footer={
        <>
          <button type="button" className="btn" onClick={closeDialog}>
            Cancel
          </button>
          <button
            type="button"
            className="btn primary"
            disabled={busy || !count}
            onClick={create}
          >
            {busy
              ? `Tracing… ${Math.round(progress * 100)}%`
              : `Create ${count} shapes`}
          </button>
        </>
      }
    >
      {!src ? (
        <p className="error">This layer has no visible pixels to trace.</p>
      ) : (
        <div className="trace-layout">
          <div className="trace-preview" aria-label="Trace preview">
            {view && (
              <svg
                viewBox={`${view.x} ${view.y} ${view.w} ${view.h}`}
                preserveAspectRatio="xMidYMid meet"
              >
                <rect
                  x={view.x}
                  y={view.y}
                  width={view.w}
                  height={view.h}
                  fill="#fff"
                />
                {lineMode && shapes?.map((s, i) => (
                  <path key={i} d={shapeData(s)} fill={s.color} />
                ))}
                {lineMode && lines.map((l, i) => (
                  <path
                    key={`l${i}`}
                    d={toSvgPathData({ anchors: l.anchors, closed: l.closed })}
                    fill="none"
                    stroke={l.color}
                    strokeWidth={lineWidth > 0 ? lineWidth : l.width}
                    strokeLinecap="round"
                    strokeLinejoin="round"
                  />
                ))}
                {!lineMode && shapes?.map((s, i) => (
                  <path
                    key={i}
                    d={shapeData(s)}
                    fillRule="evenodd"
                    fill={
                      out.strokeOnly
                        ? "none"
                        : out.colorMode === "image"
                          ? s.color
                          : out.color
                    }
                    stroke={
                      out.strokeOnly
                        ? out.colorMode === "image"
                          ? s.color
                          : out.color
                        : "none"
                    }
                    strokeWidth={out.strokeOnly ? Math.max(1, view.w / 400) : 0}
                  />
                ))}
              </svg>
            )}
            <div className="trace-stats">
              {busy
                ? "Tracing…"
                : error
                  ? ""
                  : lineMode
                    ? `${lines.length} lines · ${shapes?.length ?? 0} colours · ${nodes} nodes`
                    : `${shapes?.length ?? 0} shapes · ${nodes} nodes`}
            </div>
          </div>
          <div className="trace-controls">
            <div className="seg wide">
              {MODES.filter((m) => all || m.mode === "cartoon" || m.mode === "shapes" || m.mode === opts.mode).map((m) => (
                <button
                  key={m.mode}
                  type="button"
                  className={opts.mode === m.mode ? "active" : ""}
                  onClick={() => set({ mode: m.mode, ...m.patch })}
                  title={m.title}
                >
                  {m.label}
                </button>
              ))}
            </div>
            {opts.mode === "shapes" && (
              <label className="check">
                <input
                  type="checkbox"
                  checked={opts.centerline !== false}
                  onChange={(e) => set({ centerline: e.target.checked })}
                />{" "}
                One line (along the middle, not two edges)
              </label>
            )}
            {opts.mode === "colors" && (
              <p className="note">
                {result?.outlined
                  ? "This picture has black outlines, so each outline becomes one line (like Cartoon), never two edges."
                  : "One shape per colour area, for pictures without black outlines."}
              </p>
            )}
            {lineMode && (
              <Slider
                label={lineWidth > 0 ? "Line thickness" : "Line thickness (as in picture)"}
                suffix={lineWidth > 0 ? " px" : ""}
                min={0}
                max={40}
                step={0.5}
                value={lineWidth}
                onChange={setLineWidth}
              />
            )}
            {lineMode && (
              <Slider
                label="Join double lines"
                suffix=" px"
                min={0}
                max={16}
                value={opts.joinGap ?? 0}
                onChange={(v) => set({ joinGap: v })}
              />
            )}
            {cartoon && (
              <p className="note">Lines go on a Lines layer and colours on a Colours layer below it. The lines draw first, then each area is coloured in.</p>
            )}
            {cartoon && (
              <Slider
                label="Line darkness"
                min={20}
                max={200}
                value={opts.threshold}
                onChange={(v) => set({ threshold: v })}
              />
            )}
            {opts.mode === "colors" || cartoon ? (
              <Slider
                label="Colours"
                min={2}
                max={24}
                value={opts.colors}
                onChange={(v) => set({ colors: v })}
              />
            ) : (
              <Slider
                label={opts.mode === "edges" ? "Edge strength" : "Threshold"}
                min={1}
                max={254}
                value={opts.threshold}
                onChange={(v) => set({ threshold: v })}
              />
            )}
            {opts.mode === "shapes" && !lineMode && (
              <Slider
                label="Grey levels"
                min={1}
                max={6}
                value={opts.levels}
                onChange={(v) => set({ levels: v })}
              />
            )}
            <Slider
              label="Ignore specks"
              suffix=" px²"
              min={0}
              max={400}
              value={opts.noise}
              onChange={(v) => set({ noise: v })}
            />
            <Slider
              label="Smoothing"
              suffix="%"
              min={0}
              max={100}
              value={Math.round(opts.smoothing * 100)}
              onChange={(v) => set({ smoothing: v / 100 })}
            />
            <Slider
              label="Detail"
              suffix="%"
              min={0}
              max={100}
              value={Math.round(opts.detail * 100)}
              onChange={(v) => set({ detail: v / 100 })}
            />
            <Slider
              label="Corner angle"
              suffix="°"
              min={20}
              max={150}
              value={opts.cornerAngle}
              onChange={(v) => set({ cornerAngle: v })}
            />
            {(opts.mode === "shapes" || opts.mode === "edges") && (
              <label className="check">
                <input
                  type="checkbox"
                  checked={opts.invert}
                  onChange={(e) => set({ invert: e.target.checked })}
                />{" "}
                Invert (trace light areas)
              </label>
            )}
            {!lineMode && (<>
            <Select
              label="Colour"
              value={out.colorMode}
              options={[
                { value: "image", label: "From image" },
                { value: "single", label: "Single colour" },
              ]}
              onChange={(v) => setOut((o) => ({ ...o, colorMode: v }))}
            />
            {out.colorMode === "single" && (
              <ColorField
                label="Shape colour"
                value={out.color}
                onChange={(c) => setOut((o) => ({ ...o, color: c }))}
              />
            )}
            <label className="check">
              <input
                type="checkbox"
                checked={out.strokeOnly}
                onChange={(e) =>
                  setOut((o) => ({ ...o, strokeOnly: e.target.checked }))
                }
              />{" "}
              Outlines only (no fill)
            </label>
            </>)}
            <label className="check">
              <input
                type="checkbox"
                checked={animate}
                onChange={(e) => setAnimate(e.target.checked)}
              />{" "}
              Animate: draw the lines, then colour in
            </label>
            <label className="check">
              <input
                type="checkbox"
                checked={hideSource}
                onChange={(e) => setHideSource(e.target.checked)}
              />{" "}
              Hide the source image afterwards
            </label>
            {error && <p className="error">Tracing failed: {error}</p>}
          </div>
        </div>
      )}
    </Dialog>
  );
}
