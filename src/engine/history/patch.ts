/**
 * Structural patches between two immutable documents.
 *
 * Because edits replace only the entities they touch, comparing references
 * tells us exactly which objects/layers changed. A history entry stores just
 * those entities (before and after), never a full copy of the artwork.
 */
import type { ProjectDocument } from '@/types/document';
import type { RasterPatch } from '../raster/surfaces';

type EntityChanges<T> = Record<string, [T | undefined, T | undefined]>;

export interface Patch {
  label: string;
  time: number;
  objects: EntityChanges<ProjectDocument['objects'][string]>;
  layers: EntityChanges<ProjectDocument['layers'][string]>;
  fields: Partial<Record<FieldKey, [unknown, unknown]>>;
  /** Pixel changes (dirty-rect snapshots) for raster layers. */
  raster?: RasterPatch[];
}

const FIELD_KEYS = ['name', 'canvas', 'layerOrder', 'timeline', 'audio', 'theme', 'story', 'style', 'painter'] as const;
type FieldKey = (typeof FIELD_KEYS)[number];

function diffMap<T>(a: Record<string, T>, b: Record<string, T>): EntityChanges<T> {
  const out: EntityChanges<T> = {};
  if (a === b) return out;
  for (const k in a) if (a[k] !== b[k]) out[k] = [a[k], b[k]];
  for (const k in b) if (!(k in a)) out[k] = [undefined, b[k]];
  return out;
}

export function diffDocuments(before: ProjectDocument, after: ProjectDocument, label: string): Patch | null {
  const objects = diffMap(before.objects, after.objects);
  const layers = diffMap(before.layers, after.layers);
  const fields: Patch['fields'] = {};
  for (const k of FIELD_KEYS) if (before[k] !== after[k]) fields[k] = [before[k], after[k]];
  if (!Object.keys(objects).length && !Object.keys(layers).length && !Object.keys(fields).length) return null;
  return { label, time: Date.now(), objects, layers, fields };
}

function applyMap<T>(map: Record<string, T>, changes: EntityChanges<T>, side: 0 | 1): Record<string, T> {
  const keys = Object.keys(changes);
  if (!keys.length) return map;
  const out = { ...map };
  for (const k of keys) {
    const v = changes[k][side];
    if (v === undefined) delete out[k];
    else out[k] = v;
  }
  return out;
}

/** side 0 = undo (restore "before"), side 1 = redo (restore "after"). */
export function applyPatch(doc: ProjectDocument, patch: Patch, side: 0 | 1): ProjectDocument {
  const next: ProjectDocument = {
    ...doc,
    objects: applyMap(doc.objects, patch.objects, side),
    layers: applyMap(doc.layers, patch.layers, side),
  };
  for (const k of FIELD_KEYS) {
    const f = patch.fields[k];
    if (f) (next as unknown as Record<string, unknown>)[k] = f[side];
  }
  return next;
}
