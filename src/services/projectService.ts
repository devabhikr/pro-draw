/** Project creation, serialization, validation and entity factories. */
import type { Layer, LayerType, Paint, PathGeometry, PathObject, ProjectDocument, StrokeStyle, Transform } from '@/types/document';
import { uid } from '@/utils/id';
import { DEFAULT_THEME } from '@/engine/theme/theme';
import { geometryBounds, translateGeometry } from '@/engine/paths/pathOps';

export const DEFAULT_CANVAS = { width: 1920, height: 1080, background: '#ffffff', transparent: false };

export function createLayer(name: string, type: LayerType = 'vector'): Layer {
  return { id: uid('l'), name, type, visible: true, locked: false, opacity: 1, blendMode: 'normal', objectIds: [], parentId: null };
}

export function createDocument(name = 'Untitled', canvas = DEFAULT_CANVAS): ProjectDocument {
  const layer = createLayer('Layer 1');
  const now = Date.now();
  return {
    format: 'prodraw',
    version: 1,
    id: uid('p'),
    name,
    createdAt: now,
    updatedAt: now,
    canvas: { ...canvas },
    layers: { [layer.id]: layer },
    layerOrder: [layer.id],
    objects: {},
    timeline: { duration: 10, fps: 30, tracks: [] },
  };
}

export interface StyleDefaults {
  fill: Paint;
  stroke: StrokeStyle;
}

/**
 * Creates a path object. Geometry given in world coordinates is re-centred so the
 * object's local origin sits at its bounds centre (rotation/scale pivot).
 */
export function createPathObject(geometry: PathGeometry, layerId: string, style: StyleDefaults, name = 'Path', worldGeometry = true, transform?: Partial<Transform>): PathObject {
  let g = geometry;
  let t: Transform = { x: 0, y: 0, rotation: 0, scaleX: 1, scaleY: 1, ...transform };
  if (worldGeometry) {
    const b = geometryBounds(geometry);
    const c = { x: (b.minX + b.maxX) / 2, y: (b.minY + b.maxY) / 2 };
    if (Number.isFinite(c.x) && Number.isFinite(c.y)) {
      g = translateGeometry(geometry, { x: -c.x, y: -c.y });
      t = { ...t, x: c.x, y: c.y };
    }
  }
  return {
    id: uid('o'),
    kind: 'path',
    name,
    layerId,
    visible: true,
    locked: false,
    opacity: 1,
    transform: t,
    geometry: g,
    fill: g.closed ? style.fill : { kind: 'none' },
    stroke: style.stroke,
    fillRule: 'nonzero',
  };
}

// ---------------------------------------------------------------------------
// Serialization
// ---------------------------------------------------------------------------

export function serializeProject(doc: ProjectDocument): string {
  return JSON.stringify(doc);
}

export class ProjectFormatError extends Error {}

/** Parses and validates a project file, migrating older versions when needed. */
export function parseProject(json: string): ProjectDocument {
  let data: unknown;
  try {
    data = JSON.parse(json);
  } catch {
    throw new ProjectFormatError('The file is not valid JSON.');
  }
  return validateProject(data);
}

export function validateProject(data: unknown): ProjectDocument {
  const d = data as Partial<ProjectDocument>;
  if (!d || typeof d !== 'object' || d.format !== 'prodraw') throw new ProjectFormatError('This is not a ProDraw project file.');
  if (d.version !== 1) throw new ProjectFormatError(`Unsupported project version: ${String(d.version)}.`);
  if (!d.canvas || !(d.canvas.width > 0) || !(d.canvas.height > 0)) throw new ProjectFormatError('Project canvas settings are missing or invalid.');
  if (!d.layers || !Array.isArray(d.layerOrder) || !d.objects) throw new ProjectFormatError('Project layers are missing.');
  for (const lid of d.layerOrder) if (!d.layers[lid]) throw new ProjectFormatError(`Layer ${lid} is referenced but missing.`);
  // Drop dangling object references rather than failing the whole load.
  const layers = { ...d.layers };
  for (const lid of Object.keys(layers)) {
    const l = layers[lid];
    const ids = l.objectIds.filter((id) => d.objects![id]);
    if (ids.length !== l.objectIds.length) layers[lid] = { ...l, objectIds: ids };
  }
  linkOldColourLayers(layers, d.layerOrder);
  if (d.layerOrder.length === 0) {
    const l = createLayer('Layer 1');
    layers[l.id] = l;
    d.layerOrder = [l.id];
  }
  // Sound: keep only clips that look whole.
  const audio = d.audio && Array.isArray(d.audio.clips) ? { duck: d.audio.duck !== false, clips: d.audio.clips.filter((c) => c && typeof c.src === 'string' && c.length > 0 && c.duration > 0) } : undefined;
  const theme = d.theme && typeof d.theme === 'object' ? { ...DEFAULT_THEME, ...d.theme } : undefined;
  return {
    ...(d as ProjectDocument),
    audio,
    theme,
    story: d.story && typeof d.story === 'object' && d.story.lines && typeof d.story.lines === 'object' ? d.story : undefined,
    painter: d.painter && typeof d.painter.src === 'string' && d.painter.src && Array.isArray(d.painter.eyes) && d.painter.seconds > 0 ? d.painter : undefined,
    layers,
    timeline: d.timeline ?? { duration: 10, fps: 30, tracks: [] },
    style: d.style && ['draw-fill', 'colour-only', 'teaching', 'colour-names', 'trace'].includes(d.style) ? d.style : undefined,
  };
}

/**
 * Older projects (made before "Start after") start their Colours layer at a fixed
 * time. If the lines get slower (or the start moves), the brush colours while the
 * pen still draws, so both run at once. Link such a Colours layer to its Lines
 * layer, so the colouring always waits for the pen to finish.
 */
function linkOldColourLayers(layers: Record<string, Layer>, order: string[]) {
  const anim = order.map((id) => layers[id]).filter((l) => l?.drawAnim);
  const pens = anim.filter((l) => l.drawAnim!.pencil && !l.drawAnim!.palette && !l.drawAnim!.colourOnly);
  if (pens.length !== 1) return;
  const lines = pens[0];
  for (const l of anim) {
    const a = l.drawAnim!;
    if (l === lines || a.startAfter || a.colourOnly || !a.palette || a.pencil || a.lineWidth > 0) continue;
    layers[l.id] = { ...l, drawAnim: { ...a, startAfter: lines.id, colourOnly: true, startAt: Math.min(a.startAt, 0.3) } };
  }
}
