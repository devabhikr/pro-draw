import { describe, expect, it } from 'vitest';
import type { ProjectDocument } from '@/types/document';
import { createDocument, createLayer } from '@/services/projectService';
import { addLayer, updateLayer } from './mutations';
import { deleteLayerBlock, dropLayer, duplicateLayerBlock, groupLayers, layerAlpha, layerLocked, layerShown, membersOf, normalizeGroups, stepLayer, ungroup } from './groups';

/** Document with layers A (bottom), B, C (top); names double as lookup keys. */
function setup() {
  let d: ProjectDocument = createDocument('t');
  for (const n of ['A', 'B', 'C']) d = addLayer(d, createLayer(n));
  d = { ...d, layerOrder: d.layerOrder.filter((id) => d.layers[id].name.length === 1), layers: Object.fromEntries(Object.entries(d.layers).filter(([, l]) => l.name.length === 1)) };
  const id = (n: string) => Object.values(d.layers).find((l) => l.name === n)!.id;
  return { d, id };
}
const names = (d: ProjectDocument) => d.layerOrder.map((x) => d.layers[x].name).join(',');

describe('layer groups', () => {
  it('groups layers into a block directly below the group', () => {
    const { d, id } = setup();
    const r = groupLayers(d, [id('A'), id('C')], 'G');
    expect(names(r.doc)).toBe('B,A,C,G');
    expect(membersOf(r.doc, r.groupId!).map((x) => r.doc.layers[x].name)).toEqual(['A', 'C']);
  });

  it('group visibility, lock and opacity apply to members', () => {
    const { d, id } = setup();
    let { doc, groupId } = groupLayers(d, [id('B')], 'G');
    doc = updateLayer(doc, groupId!, { visible: false, locked: true, opacity: 0.5 });
    const b = doc.layers[id('B')];
    expect(layerShown(doc, b)).toBe(false);
    expect(layerLocked(doc, b)).toBe(true);
    expect(layerAlpha(doc, b)).toBe(0.5);
    expect(layerShown(doc, doc.layers[id('A')])).toBe(true);
  });

  it('drag and drop moves layers into and out of groups, and groups as a block', () => {
    const { d, id } = setup();
    const g = groupLayers(d, [id('B')], 'G');
    let doc = dropLayer(g.doc, id('A'), g.groupId!, 'below');
    expect(names(doc)).toBe('B,A,G,C');
    expect(doc.layers[id('A')].parentId).toBe(g.groupId);
    doc = dropLayer(doc, id('A'), id('C'), 'above');
    expect(doc.layers[id('A')].parentId).toBeNull();
    expect(names(doc)).toBe('B,G,C,A');
    doc = dropLayer(doc, g.groupId!, id('A'), 'above');
    expect(names(doc)).toBe('C,A,B,G');
    doc = dropLayer(doc, id('C'), id('B'), 'above');
    expect(doc.layers[id('C')].parentId).toBe(g.groupId);
    expect(names(doc)).toBe('A,B,C,G');
  });

  it('arrow steps leave a group at its edge and hop over whole groups', () => {
    const { d, id } = setup();
    const g = groupLayers(d, [id('B')], 'G');
    let doc = stepLayer(g.doc, id('C'), -1);
    expect(names(doc)).toBe('A,C,B,G');
    doc = stepLayer(doc, id('B'), 1);
    expect(doc.layers[id('B')].parentId).toBeNull();
    expect(names(doc)).toBe('A,C,G,B');
  });

  it('ungroup keeps layers, delete removes the whole group, duplicate copies members', () => {
    const { d, id } = setup();
    const g = groupLayers(d, [id('A'), id('B')], 'G');
    expect(names(ungroup(g.doc, g.groupId!))).toBe('A,B,C');
    expect(ungroup(g.doc, g.groupId!).layers[id('A')].parentId).toBeNull();
    expect(names(deleteLayerBlock(g.doc, g.groupId!))).toBe('C');
    const dup = duplicateLayerBlock(g.doc, g.groupId!);
    expect(names(dup.doc)).toBe('A,B,G,A,B,G copy,C');
    expect(dup.pairs).toHaveLength(2);
    expect(membersOf(dup.doc, dup.layerId)).toHaveLength(2);
  });

  it('normalize repairs members out of place and dangling parents', () => {
    const { d, id } = setup();
    const g = groupLayers(d, [id('A')], 'G');
    const broken = { ...g.doc, layerOrder: [g.groupId!, id('B'), id('A'), id('C')], layers: { ...g.doc.layers, [id('C')]: { ...g.doc.layers[id('C')], parentId: 'missing' } } };
    const fixed = normalizeGroups(broken);
    expect(names(fixed)).toBe('A,G,B,C');
    expect(fixed.layers[id('C')].parentId).toBeNull();
  });
});
