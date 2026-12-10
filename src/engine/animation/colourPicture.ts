/**
 * Colour from picture: instead of a flat colour, each shape shows its own part
 * of a coloured picture (with its shading, shine and glitter). The picture sits
 * on the page once per layer (`<defs>`), and every shape uses it, cut to the
 * shape's outline. The brush, sweep and fade reveal it the same way as a colour.
 */
import type { ColourPicture, DrawAnimation, Id, Layer, PathObject } from '@/types/document';
import { fromTransform, toSvgMatrix } from '../math/matrix';
import { toSvgPathData } from '../paths/pathOps';
import { pictureToken } from './realBrushArt';

const safe = (s: string) => s.replace(/[^\w-]/g, '');
const n2 = (v: number) => +v.toFixed(2);

/** The layer's colour picture, when it has one. */
export const colourPictureOf = (l: (Layer & { drawAnim?: DrawAnimation }) | undefined): ColourPicture | null => (l?.drawAnim?.picture?.src ? l.drawAnim.picture : null);

export const pictureId = (layerId: Id) => `cpic-${safe(layerId)}`;

/** The picture itself, defined once for the layer (not shown on its own). */
export function pictureDefs(layerId: Id, p: ColourPicture): string {
  return `<defs><image id="${pictureId(layerId)}" href="${pictureToken(p.src)}" x="${n2(p.x)}" y="${n2(p.y)}" width="${n2(p.w)}" height="${n2(p.h)}" preserveAspectRatio="none"/></defs>`;
}

/** One shape's part of the picture. `extra` goes on the outer group (opacity, clip of a sweep…). */
export function pictureFill(layerId: Id, o: PathObject, extra = ''): string {
  const cid = `cpc-${safe(o.id)}`;
  const clip = `<clipPath id="${cid}" clipPathUnits="userSpaceOnUse"><path d="${toSvgPathData(o.geometry)}" transform="${toSvgMatrix(fromTransform(o.transform))}" clip-rule="${o.fillRule}"/></clipPath>`;
  const op = o.opacity < 1 && !/\bopacity=/.test(extra) ? ` opacity="${o.opacity}"` : '';
  return `${clip}<g${extra ? ` ${extra}` : ''}${op}><g clip-path="url(#${cid})"><use href="#${pictureId(layerId)}"/></g></g>`;
}
