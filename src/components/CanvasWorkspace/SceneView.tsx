/**
 * Live SVG renderer for the document. Each layer is its own <svg> stacked in
 * the artboard (so raster <canvas> layers can be interleaved in Phase 5), and
 * each object is a memoized component subscribed only to its own entity —
 * editing one shape re-renders only that shape.
 */
import { memo, useEffect, useMemo, useRef, useSyncExternalStore, type ReactNode } from 'react';
import type { Paint } from '@/types/document';
import { useAnimation, useDocument, useTool } from '@/stores/hooks';
import { getSurface } from '@/engine/raster/surfaces';
import { isRevealCover, revealPlayerFor } from '@/engine/animation/reveal';
import { fromTransform, toSvgMatrix } from '@/engine/math/matrix';
import { geometryBounds, toSvgPathData } from '@/engine/paths/pathOps';
import { documentToSvg, gradientMarkup, markupFor, needsBox, paintRef, paintServerId } from '@/engine/rendering/paint';
import { finishMarkup, finishScale, popupStart } from '@/engine/theme/fun';
import { inkColour, neonDefs, neonOn, neonWrap, themeBackMarkup, themeFrontMarkup } from '@/engine/theme/theme';
import { drawLayerMarkup, drawToolsMarkup, hasDrawAnim } from '@/engine/animation/drawAnim';
import { resolveArt } from '@/engine/animation/realBrushArt';
import { useRealBrushArt } from '@/services/realBrush';
import { layerAlpha, layerShown } from '@/engine/document/groups';
import { stickerAt } from '@/engine/theme/stickers';
import { loopMix } from '@/engine/theme/loop';
import { isPopupReady, popupOn, popupRest, popupVersion, setPopupReady, subscribePopup } from '@/engine/theme/popup';
import { PopupStage, preparePopup } from '@/services/popup3d';
import { painterOn } from '@/engine/painter/show';
import { paintingFor, paintingVersion, PainterStage, preparePainting, subscribePainting } from '@/services/painter';
import { toast } from '@/stores/uiStore';
import type { ProjectDocument } from '@/types/document';

/** The document to draw flat at this time: without the shapes that are up as a 3D toy (pop-up ending). */
function useFlat(doc: ProjectDocument, time: number): ProjectDocument {
  useSyncExternalStore(subscribePopup, popupVersion);
  return useMemo(() => popupRest(doc, popupStart(doc), time) ?? doc, [doc, time, popupVersion()]);
}

/** An animated sticker: still while editing, moving (and appearing on time) while the video plays. */
function StickerView({ id }: { id: string }) {
  const doc = useDocument((s) => s.doc);
  const o = doc.objects[id];
  const animating = useAnimation((s) => s.playing || s.time > 0);
  const time = useAnimation((s) => (s.playing || s.time > 0 ? s.time : 0));
  const flat = useFlat(doc, animating ? time : 0);
  if (!o?.sticker || !flat.objects[id].visible) return null;
  const markup = stickerAt(doc, o, animating ? time : undefined);
  return <g dangerouslySetInnerHTML={{ __html: markup }} />;
}

/** Shown state and opacity of a layer, including its group's. */
function useLook(id: string) {
  const shown = useDocument((s) => (s.doc.layers[id] ? layerShown(s.doc, s.doc.layers[id]) : false));
  const alpha = useDocument((s) => (s.doc.layers[id] ? layerAlpha(s.doc, s.doc.layers[id]) : 1));
  return { shown, alpha };
}

function GradientDef({ paint, id }: { paint: Paint; id: string }) {
  if (paint.kind === 'linear')
    return (
      <linearGradient id={id} x1={paint.x1} y1={paint.y1} x2={paint.x2} y2={paint.y2}>
        {paint.stops.map((s, i) => (
          <stop key={i} offset={s.offset} stopColor={s.color} stopOpacity={s.opacity} />
        ))}
      </linearGradient>
    );
  if (paint.kind === 'radial')
    return (
      <radialGradient id={id} cx={paint.cx} cy={paint.cy} r={paint.r}>
        {paint.stops.map((s, i) => (
          <stop key={i} offset={s.offset} stopColor={s.color} stopOpacity={s.opacity} />
        ))}
      </radialGradient>
    );
  return null;
}

export const ObjectView = memo(function ObjectView({ id }: { id: string }) {
  const o = useDocument((s) => s.doc.objects[id]);
  const theme = useDocument((s) => s.doc.theme);
  if (!o || !o.visible) return null;
  if (o.sticker) return <StickerView id={id} />;
  const fill = paintRef(o.fill, o.id, 'fill');
  const stroke = paintRef(o.stroke.paint, o.id, 'stroke');
  // On a chalkboard, dark lines show in chalk.
  if (o.stroke.paint.kind === 'solid') stroke.value = inkColour({ theme }, stroke.value);
  const hasGradient = o.fill.kind === 'linear' || o.fill.kind === 'radial' || o.stroke.paint.kind === 'linear' || o.stroke.paint.kind === 'radial';
  const served = (p: Paint) => p.kind === 'pattern' || p.kind === 'texture' || p.kind === 'image';
  const box = needsBox(o.fill) || needsBox(o.stroke.paint) ? geometryBounds(o.geometry) : undefined;
  const patterns = (served(o.fill) ? gradientMarkup(o.fill, paintServerId(o.id, 'fill'), box) : '') + (served(o.stroke.paint) ? gradientMarkup(o.stroke.paint, paintServerId(o.id, 'stroke'), box) : '');
  return (
    <>
      {hasGradient && (
        <defs>
          <GradientDef paint={o.fill} id={paintServerId(o.id, 'fill')} />
          <GradientDef paint={o.stroke.paint} id={paintServerId(o.id, 'stroke')} />
        </defs>
      )}
      {patterns && <defs dangerouslySetInnerHTML={{ __html: resolveArt(patterns, 'blob') }} />}
      <path
        data-id={o.id}
        d={toSvgPathData(o.geometry)}
        transform={toSvgMatrix(fromTransform(o.transform))}
        fill={fill.value}
        fillOpacity={fill.opacity}
        fillRule={o.fillRule}
        stroke={stroke.value}
        strokeOpacity={stroke.opacity}
        strokeWidth={o.stroke.width}
        strokeLinecap={o.stroke.cap}
        strokeLinejoin={o.stroke.join}
        strokeDasharray={o.stroke.dash?.join(' ')}
        opacity={o.opacity}
      />
    </>
  );
});

/** Mounts the layer's raster surface (and the live stroke buffer while painting). */
const RasterLayerView = memo(function RasterLayerView({ id, width, height }: { id: string; width: number; height: number }) {
  const layer = useDocument((s) => s.doc.layers[id]);
  const look = useLook(id);
  const preview = useTool((s) => (s.interaction.strokePreview?.layerId === id ? s.interaction.strokePreview : null));
  // A sketch to draw over is hidden while the animation plays, as it will be in the video.
  const hideGuide = useAnimation((s) => !!layer?.guide && (s.playing || s.time > 0));
  const host = useRef<HTMLDivElement>(null);
  useEffect(() => {
    const el = host.current;
    if (!el) return;
    const c = getSurface(id, width, height);
    el.prepend(c);
    return () => c.remove();
  }, [id, width, height]);
  useEffect(() => {
    const el = host.current;
    if (!el || !preview) return;
    const c = preview.canvas;
    c.className = 'layer-canvas stroke-preview';
    c.style.opacity = String(preview.opacity);
    el.append(c);
    return () => c.remove();
  }, [preview]);
  if (!layer) return null;
  return (
    <div
      ref={host}
      className="layer-raster"
      data-layer={id}
      data-guide={layer.guide ? '' : undefined}
      style={{ opacity: look.alpha, display: look.shown && !hideGuide ? undefined : 'none', mixBlendMode: layer.blendMode === 'normal' ? undefined : layer.blendMode }}
    />
  );
});

/**
 * Reveal cover: shows the live cover while editing, and the replayed cover
 * (from the recorded strokes) when the timeline is playing or scrubbed.
 */
const RevealCoverView = memo(function RevealCoverView({ id, width, height }: { id: string; width: number; height: number }) {
  const layer = useDocument((s) => s.doc.layers[id]);
  const look = useLook(id);
  const time = useAnimation((s) => s.time);
  const playing = useAnimation((s) => s.playing);
  const ghost = useTool((s) => s.revealGhost && s.active === 'reveal');
  const host = useRef<HTMLDivElement>(null);
  const reveal = isRevealCover(layer) ? layer.reveal : null;
  const replay = !!reveal && reveal.strokes.length > 0 && (playing || time > 0);
  useEffect(() => {
    const el = host.current;
    if (!el) return;
    const c = replay ? revealPlayerFor(id, width, height).canvas : getSurface(id, width, height);
    c.classList.add('layer-canvas');
    el.prepend(c);
    return () => c.remove();
  }, [id, width, height, replay]);
  useEffect(() => {
    if (replay && reveal) revealPlayerFor(id, width, height).renderAt(reveal, time, width, height);
  }, [replay, reveal, time, id, width, height]);
  if (!layer) return null;
  return (
    <div
      ref={host}
      className="layer-raster"
      data-layer={id}
      data-reveal={replay ? 'replay' : 'live'}
      style={{ opacity: look.alpha * (ghost && !replay ? 0.55 : 1), display: look.shown ? undefined : 'none' }}
    />
  );
});

/** A vector layer playing its draw & colour animation (same markup as export). */
function AnimatedVectorLayer({ id, width, height }: { id: string; width: number; height: number }) {
  const whole = useDocument((s) => s.doc);
  const time = useAnimation((s) => s.time);
  const doc = useFlat(whole, time);
  const layer = doc.layers[id];
  const look = useLook(id);
  // Real brush pictures are painted in the background; the layer redraws when they are ready.
  useRealBrushArt(doc);
  if (!hasDrawAnim(layer)) return null;
  return (
    <svg
      className="layer-svg"
      data-layer={id}
      data-draw-anim="playing"
      viewBox={`0 0 ${width} ${height}`}
      preserveAspectRatio="none"
      overflow="visible"
      style={{ opacity: look.alpha, display: look.shown ? undefined : 'none', mixBlendMode: layer.blendMode === 'normal' ? undefined : layer.blendMode }}
      dangerouslySetInnerHTML={{ __html: resolveArt(neonWrap(doc, drawLayerMarkup(doc, layer, time, markupFor(doc), false)), 'blob') }}
    />
  );
}

/** Pens, brushes and hands of the draw & colour animations, above all layers. */
function DrawToolsOverlay({ width, height }: { width: number; height: number }) {
  const doc = useDocument((s) => s.doc);
  const time = useAnimation((s) => s.time);
  const animating = useAnimation((s) => s.playing || s.time > 0);
  const flat = useFlat(doc, animating ? time : 0);
  if (!animating) return null;
  const markup = resolveArt(drawToolsMarkup(flat, time, markupFor(doc), (l) => layerShown(doc, l)) + finishMarkup(doc, time), 'blob');
  if (!markup) return null;
  return <svg className="layer-svg" data-draw-tools="" viewBox={`0 0 ${width} ${height}`} preserveAspectRatio="none" overflow="visible" style={{ pointerEvents: 'none' }} dangerouslySetInnerHTML={{ __html: markup }} />;
}

let popupWarned = false;

/** 3D pop-up ending: the finished picture as a balloon toy, on its own see-through canvas. */
function PopupView({ width, height }: { width: number; height: number }) {
  const doc = useDocument((s) => s.doc);
  const time = useAnimation((s) => s.time);
  const animating = useAnimation((s) => s.playing || s.time > 0);
  const host = useRef<HTMLDivElement>(null);
  const stage = useRef<PopupStage | null>(null);
  useSyncExternalStore(subscribePopup, popupVersion);
  const on = popupOn(doc);
  const start = useMemo(() => popupStart(doc), [doc]);
  const warn = (e: unknown) => {
    if (!popupWarned) console.warn('The 3D pop-up could not be drawn; the picture stays flat.', e);
    popupWarned = true;
  };
  // The toy is made in the background as soon as the video plays, so it is ready at the end.
  useEffect(() => {
    if (!on || !animating || popupWarned) return;
    const id = setTimeout(() => preparePopup(doc).catch(warn), 150);
    return () => clearTimeout(id);
  }, [doc, on, animating]);
  useEffect(() => () => void (stage.current?.dispose(), (stage.current = null)), []);
  const up = on && start !== null && time >= start && isPopupReady(doc);
  useEffect(() => {
    if (!up || !host.current) return;
    try {
      const s = (stage.current ??= new PopupStage());
      const k = Math.min(1, 1600 / Math.max(width, height));
      s.render(doc, time - start!, Math.round(width * k), Math.round(height * k));
      s.canvas.className = 'layer-canvas';
      if (s.canvas.parentElement !== host.current) host.current.append(s.canvas);
    } catch (e) {
      warn(e);
      setPopupReady(null);
    }
  }, [up, doc, time, start, width, height]);
  return <div ref={host} className="layer-raster" data-popup={up ? 'up' : 'off'} style={{ display: up ? undefined : 'none', pointerEvents: 'none' }} />;
}

/** Paint like a painter: the whole video on one canvas, in place of the layers. */
function PainterView({ width, height }: { width: number; height: number }) {
  const doc = useDocument((s) => s.doc);
  const time = useAnimation((s) => s.time);
  const host = useRef<HTMLDivElement>(null);
  const stage = useRef<PainterStage | null>(null);
  useSyncExternalStore(subscribePainting, paintingVersion);
  const painting = paintingFor(doc.painter);
  useEffect(() => {
    if (!painting && doc.painter) preparePainting(doc.painter).catch((e: Error) => toast(e.message, 'error'));
  }, [painting, doc.painter]);
  useEffect(() => {
    if (!painting || !host.current) return;
    if (stage.current?.painting !== painting) {
      stage.current?.canvas.remove();
      stage.current = new PainterStage(painting);
    }
    const s = stage.current;
    const k = Math.min(1, 1600 / Math.max(width, height));
    s.render(doc, time, Math.round(width * k), Math.round(height * k));
    s.canvas.className = 'layer-canvas';
    if (s.canvas.parentElement !== host.current) host.current.append(s.canvas);
  }, [painting, doc, time, width, height]);
  return (
    <div ref={host} className="layer-raster" data-painter={painting ? 'ready' : 'wait'} style={{ pointerEvents: 'none' }}>
      {!painting && <div className="painter-wait">Getting the brush ready…</div>}
    </div>
  );
}

/** Loop ending: the start of the video fades in over the end. */
function LoopOverlay() {
  const doc = useDocument((s) => s.doc);
  const time = useAnimation((s) => s.time);
  const mix = loopMix(doc, time);
  const on = mix > 0;
  const markup = useMemo(() => (on ? resolveArt(documentToSvg(doc, { time: 0 }), 'blob') : ''), [doc, on]);
  if (!on) return null;
  return <div data-loop="" style={{ position: 'absolute', inset: 0, opacity: mix, pointerEvents: 'none' }} className="loop-overlay" dangerouslySetInnerHTML={{ __html: markup }} />;
}

const LayerView = memo(function LayerView({ id, width, height }: { id: string; width: number; height: number }) {
  const layer = useDocument((s) => s.doc.layers[id]);
  const neon = useDocument((s) => neonOn(s.doc));
  const look = useLook(id);
  const animating = useAnimation((s) => s.playing || s.time > 0);
  if (layer && layer.type === 'mask') return <RevealCoverView id={id} width={width} height={height} />;
  if (layer && (layer.type === 'raster' || layer.type === 'reference')) return <RasterLayerView id={id} width={width} height={height} />;
  if (!layer || layer.type !== 'vector') return null;
  if (animating && hasDrawAnim(layer)) return <AnimatedVectorLayer id={id} width={width} height={height} />;
  return (
    <svg
      className="layer-svg"
      data-layer={id}
      viewBox={`0 0 ${width} ${height}`}
      preserveAspectRatio="none"
      overflow="visible"
      style={{ opacity: look.alpha, display: look.shown ? undefined : 'none', mixBlendMode: layer.blendMode === 'normal' ? undefined : layer.blendMode }}
    >
      {neon && <g dangerouslySetInnerHTML={{ __html: neonDefs(Math.min(width, height)) }} />}
      <g filter={neon ? 'url(#neon-glow)' : undefined}>
        {layer.objectIds.map((oid) => (
          <ObjectView key={oid} id={oid} />
        ))}
      </g>
    </svg>
  );
});

/** Video theme: the board behind the picture, or the frame over its edges. */
const ThemeView = memo(function ThemeView({ part }: { part: 'back' | 'front' }) {
  const theme = useDocument((s) => s.doc.theme);
  const canvas = useDocument((s) => s.doc.canvas);
  const markup = theme ? (part === 'back' ? themeBackMarkup({ theme, canvas }) : themeFrontMarkup({ theme, canvas })) : '';
  if (!markup) return null;
  return (
    <svg
      className="layer-svg"
      data-theme-part={part}
      viewBox={`0 0 ${canvas.width} ${canvas.height}`}
      preserveAspectRatio="none"
      style={{ pointerEvents: 'none', overflow: 'hidden' }}
      dangerouslySetInnerHTML={{ __html: markup }}
    />
  );
});

/** The picture bounces when it is finished (fun end show). */
function Bounce({ children }: { children: ReactNode }) {
  const doc = useDocument((s) => s.doc);
  const time = useAnimation((s) => s.time);
  const scale = finishScale(doc, time);
  return <div style={{ position: 'absolute', inset: 0, transform: scale !== 1 ? `scale(${scale.toFixed(4)})` : undefined, transformOrigin: '50% 50%' }}>{children}</div>;
}

export function SceneView() {
  const order = useDocument((s) => s.doc.layerOrder);
  const width = useDocument((s) => s.doc.canvas.width);
  const height = useDocument((s) => s.doc.canvas.height);
  const painter = useDocument((s) => painterOn(s.doc));
  const animating = useAnimation((s) => s.playing || s.time > 0);
  if (painter && animating)
    return (
      <>
        <ThemeView part="back" />
        <PainterView width={width} height={height} />
        <ThemeView part="front" />
      </>
    );
  return (
    <>
      <ThemeView part="back" />
      <Bounce>
        {order.map((id) => (
          <LayerView key={id} id={id} width={width} height={height} />
        ))}
        <PopupView width={width} height={height} />
        <ThemeView part="front" />
        <DrawToolsOverlay width={width} height={height} />
      </Bounce>
      <LoopOverlay />
    </>
  );
}
