/**
 * Colour look: shapes coloured in the draw & colour video can look like real
 * crayon (waxy grain, paper showing through, stroke marks) or real marker
 * (streaks where the strokes overlap, darker ink at the edge), instead of flat.
 * Plain SVG over the flat colour, so the canvas, PNG and video match.
 */
import type { PathObject, ProjectDocument } from '@/types/document';
import { fromTransform, toSvgMatrix } from '../math/matrix';
import { toSvgPathData } from '../paths/pathOps';

export type ColourLook = 'flat' | 'crayon' | 'marker';

export const colourLookOf = (doc: Pick<ProjectDocument, 'theme'>): ColourLook => doc.theme?.colourLook ?? 'flat';

const esc = (s: string) => s.replace(/[^a-zA-Z0-9_-]/g, '_');

/** A darker shade of a #rrggbb colour (k = 0..1). */
export function darker(c: string, k: number): string {
  const m = /^#?([0-9a-f]{6})$/i.exec(c.trim());
  if (!m) return '#000000';
  const n = parseInt(m[1], 16);
  const ch = (v: number) => Math.round(v * (1 - k)).toString(16).padStart(2, '0');
  return `#${ch((n >> 16) & 255)}${ch((n >> 8) & 255)}${ch(n & 255)}`;
}

/** Shared pattern for crayon: paper grain showing through the wax. `u` = short side of the canvas. */
export function crayonDefs(u: number): string {
  const tile = Math.max(40, Math.round(u * 0.09));
  return (
    `<defs><filter id="look-grain-f" x="0" y="0" width="${tile}" height="${tile}" filterUnits="userSpaceOnUse">` +
    `<feTurbulence type="fractalNoise" baseFrequency="${(22 / tile).toFixed(3)} ${(7 / tile).toFixed(3)}" numOctaves="3" seed="11" stitchTiles="stitch"/>` +
    `<feColorMatrix type="matrix" values="0 0 0 0 1  0 0 0 0 1  0 0 0 0 1  0 0 0 -6 2.85"/></filter>` +
    `<pattern id="look-grain" patternUnits="userSpaceOnUse" width="${tile}" height="${tile}" patternTransform="rotate(-28)"><rect width="${tile}" height="${tile}" filter="url(#look-grain-f)"/></pattern></defs>`
  );
}

/**
 * Markup drawn over a shape's flat colour. `strokes` is the brush path painted so
 * far (or null when the colour is not brushed in) and `width` its brush width.
 */
export function lookOverlay(look: ColourLook, o: PathObject, colour: string, strokes: string | null, width: number): string {
  if (look === 'flat') return '';
  const mx = toSvgMatrix(fromTransform(o.transform));
  const d = toSvgPathData(o.geometry);
  const cid = `look-clip-${esc(o.id)}`;
  const clip = `<clipPath id="${cid}"><path d="${d}" transform="${mx}" clip-rule="${o.fillRule}"/></clipPath>`;
  const w = Math.max(2, width);
  if (look === 'marker') {
    // Each pass leaves a darker edge; where passes overlap the ink builds up into streaks.
    const streaks = strokes
      ? `<path d="${strokes}" fill="none" stroke="${darker(colour, 0.22)}" stroke-opacity="0.7" stroke-width="${w.toFixed(1)}" stroke-linecap="round" stroke-linejoin="round"/>` +
        `<path d="${strokes}" fill="none" stroke="${colour}" stroke-width="${(w * 0.66).toFixed(1)}" stroke-linecap="round" stroke-linejoin="round"/>`
      : '';
    // Ink pools a little at the outline.
    const edge = `<path d="${d}" transform="${mx}" fill="none" stroke="${darker(colour, 0.3)}" stroke-opacity="0.45" stroke-width="${(w * 0.35).toFixed(1)}" vector-effect="non-scaling-stroke"/>`;
    return `${clip}<g clip-path="url(#${cid})" data-look="marker">${streaks}${edge}</g>`;
  }
  // Crayon: lighter wax marks along the strokes, and paper grain showing through.
  const marks = strokes
    ? `<path d="${strokes}" fill="none" stroke="#ffffff" stroke-opacity="0.22" stroke-width="${(w * 0.16).toFixed(1)}" stroke-dasharray="${(w * 0.5).toFixed(1)} ${(w * 0.25).toFixed(1)}" stroke-linecap="round" transform="translate(${(w * 0.18).toFixed(1)} 0)"/>` +
      `<path d="${strokes}" fill="none" stroke="${darker(colour, 0.15)}" stroke-opacity="0.3" stroke-width="${(w * 0.12).toFixed(1)}" stroke-dasharray="${(w * 0.35).toFixed(1)} ${(w * 0.4).toFixed(1)}" stroke-linecap="round" transform="translate(0 ${(-w * 0.22).toFixed(1)})"/>`
    : '';
  const grain = `<path d="${d}" transform="${mx}" fill="url(#look-grain)" fill-rule="${o.fillRule}"/>`;
  return `${clip}<g clip-path="url(#${cid})" data-look="crayon">${marks}${grain}</g>`;
}
