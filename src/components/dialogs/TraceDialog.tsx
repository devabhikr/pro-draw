/**
 * Auto-trace dialog: live preview of the traced shapes (computed in a Web
 * Worker as settings change), then "Create shapes" adds them as editable paths
 * on a new vector layer above the source image.
 */
import { useEffect, useMemo, useState } from "react";
import { useDocument, useSelection } from "@/stores/hooks";
import { toast } from "@/stores/uiStore";
import {
  DEFAULT_TRACE,
  type TracedShape,
  type TraceOptions,
} from "@/engine/trace/trace";
import { toSvgPathData } from "@/engine/paths/pathOps";
import {
  addTracedShapes,
  isLineShape,
  LINE_STYLES,
  lineLook,
  runTrace,
  traceSource,
  type TraceOutput,
  type TraceSource,
} from "@/services/traceService";
import { ColorField, Select, Slider } from "../common/Fields";
import { Dialog, closeDialog } from "./Dialogs";
import * as cmd from "@/app/commands";

const shapeData = (s: TracedShape) =>
  toSvgPathData({
    anchors: s.outer,
    closed: s.line ? s.line.closed : true,
    holes: s.holes,
  });

export function TraceDialog() {
  const layerId = useSelection((s) => s.activeLayerId);
  const layer = useDocument((s) => s.doc.layers[layerId]);
  const [opts, setOpts] = useState<TraceOptions>(DEFAULT_TRACE);
  const [out, setOut] = useState<TraceOutput>({
    colorMode: "image",
    color: "#1d1d24",
    strokeOnly: false,
    lineStyle: "pencil",
  });
  const lineArt = opts.mode !== "colors";
  const single = lineArt && opts.centerline;
  const showsLines = single || out.strokeOnly;
  const [hideSource, setHideSource] = useState(true);
  const [animate, setAnimate] = useState(true);
  const [shapes, setShapes] = useState<TracedShape[] | null>(null);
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
          setShapes(r);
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
    shapes?.reduce(
      (n, s) => n + s.outer.length + s.holes.reduce((m, h) => m + h.length, 0),
      0,
    ) ?? 0;
  const view = src
    ? {
        x: src.place.offset.x,
        y: src.place.offset.y,
        w: src.image.width * src.place.scale,
        h: src.image.height * src.place.scale,
      }
    : null;

  const create = () => {
    if (!shapes?.length || !layerId) return;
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
            disabled={busy || !shapes?.length}
            onClick={create}
          >
            {busy
              ? `Tracing… ${Math.round(progress * 100)}%`
              : `Create ${shapes?.length ?? 0} shapes`}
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
                {shapes?.map((s, i) => {
                  const color = out.colorMode === "image" ? s.color : out.color;
                  const asLine = isLineShape(s, out);
                  const look = lineLook(out.lineStyle, s);
                  return (
                    <path
                      key={i}
                      d={shapeData(s)}
                      fillRule="evenodd"
                      fill={asLine ? "none" : color}
                      stroke={asLine ? color : "none"}
                      strokeOpacity={look.opacity}
                      strokeWidth={asLine ? look.width : 0}
                      strokeLinecap="round"
                      strokeLinejoin="round"
                    />
                  );
                })}
              </svg>
            )}
            <div className="trace-stats">
              {busy
                ? "Tracing…"
                : error
                  ? ""
                  : `${shapes?.length ?? 0} shapes · ${nodes} nodes`}
            </div>
          </div>
          <div className="trace-controls">
            <div className="seg wide">
              <button
                type="button"
                className={opts.mode === "colors" ? "active" : ""}
                onClick={() => set({ mode: "colors" })}
                title="One shape per colour area: best for coloured pictures"
              >
                Colours
              </button>
              <button
                type="button"
                className={opts.mode === "shapes" ? "active" : ""}
                onClick={() => set({ mode: "shapes", threshold: 128 })}
                title="Dark areas become shapes: best for black line art"
              >
                Line art
              </button>
              <button
                type="button"
                className={opts.mode === "edges" ? "active" : ""}
                onClick={() => set({ mode: "edges", threshold: 40, levels: 1 })}
              >
                Edges
              </button>
            </div>
            {opts.mode === "colors" ? (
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
            {opts.mode === "shapes" && (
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
            {opts.mode !== "colors" && (
              <label className="check">
                <input
                  type="checkbox"
                  checked={opts.invert}
                  onChange={(e) => set({ invert: e.target.checked })}
                />{" "}
                Invert (trace light areas)
              </label>
            )}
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
            {lineArt && (
              <div className="seg wide" aria-label="Line type">
                <button
                  type="button"
                  className={opts.centerline ? "active" : ""}
                  onClick={() => set({ centerline: true })}
                  title="Each ink line becomes one stroke along its middle"
                >
                  Single line
                </button>
                <button
                  type="button"
                  className={!opts.centerline ? "active" : ""}
                  onClick={() => set({ centerline: false })}
                  title="Each ink line becomes a shape with an edge on both sides"
                >
                  Double line
                </button>
              </div>
            )}
            {!single && (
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
            )}
            {showsLines && (
              <Select
                label="Line style"
                value={out.lineStyle}
                options={LINE_STYLES.filter(
                  (s) => single || s.value !== "image",
                ).map((s) => ({ value: s.value, label: s.label }))}
                onChange={(v) => setOut((o) => ({ ...o, lineStyle: v }))}
              />
            )}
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
