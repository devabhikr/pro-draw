/**
 * Draws the 3D pop-up ending (see engine/theme/popup.ts) with WebGL.
 *
 * `preparePopup` makes the toy once per picture: a picture of the finished drawing (its
 * skin) and a height map. A `PopupStage` then draws it at any time on its own see-through
 * canvas, exactly as big as the page, so the editor and the video export look the same.
 * three.js is loaded only when the pop-up is switched on.
 */
import type * as Three from 'three';
import type { ProjectDocument } from '@/types/document';
import { fromTransform } from '@/engine/math/matrix';
import { toSvgPathData } from '@/engine/paths/pathOps';
import { documentToSvg } from '@/engine/rendering/paint';
import { fillHoles, isPopupReady, popupHeights, popupOnly, popupOn, popupPose, popupToy, setPopupReady, softBlur, type PartMask } from '@/engine/theme/popup';
import { popupStart } from '@/engine/theme/fun';
import { boardColour } from '@/engine/theme/theme';
import { paintRealBrush } from './realBrush';

type ThreeModule = typeof Three;

interface ToyShape {
  /** Where the grid lies on the page (document px) and its cell size. */
  x: number;
  y: number;
  cell: number;
  w: number;
  h: number;
  heights: Float32Array;
  outline: Uint8Array;
  skin: HTMLCanvasElement;
  /** The drawing itself, without the margin. */
  size: { w: number; h: number };
}

/** Cells along the longer side of the picture. */
const GRID = 380;
/** Longest side of the skin picture in px. */
const SKIN = 1500;

let THREE: ThreeModule | null = null;
let room: typeof import('three/examples/jsm/environments/RoomEnvironment.js').RoomEnvironment | null = null;
let shape: ToyShape | null = null;
interface Job {
  doc: ProjectDocument;
  done: Promise<void>;
}
let job: Job | null = null;

const makeCanvas = (w: number, h: number): [HTMLCanvasElement, CanvasRenderingContext2D] => {
  const c = document.createElement('canvas');
  c.width = Math.max(1, Math.round(w));
  c.height = Math.max(1, Math.round(h));
  return [c, c.getContext('2d', { willReadFrequently: true })!];
};

const loadSvg = async (svg: string): Promise<HTMLImageElement> => {
  const url = URL.createObjectURL(new Blob([svg], { type: 'image/svg+xml' }));
  try {
    const img = new Image();
    img.src = url;
    await img.decode();
    return img;
  } finally {
    URL.revokeObjectURL(url);
  }
};

const alphaMask = (ctx: CanvasRenderingContext2D, w: number, h: number): PartMask => {
  const d = ctx.getImageData(0, 0, w, h).data;
  const mask = new Uint8Array(w * h);
  let area = 0;
  for (let i = 0; i < mask.length; i++) if (d[i * 4 + 3] > 127) (mask[i] = 1), area++;
  return { mask, area };
};

async function buildShape(doc: ProjectDocument): Promise<ToyShape | null> {
  const toy = popupToy(doc);
  const start = popupStart(doc);
  if (!toy || start === null) return null;
  const { box, members } = toy;
  const size = { w: box.maxX - box.minX, h: box.maxY - box.minY };
  const long = Math.max(size.w, size.h);
  if (!(long > 4)) return null;

  // Line width: the usual pen line of the picture.
  const widths: number[] = [];
  for (const lid of doc.layerOrder) {
    const l = doc.layers[lid];
    for (const id of l.objectIds ?? []) {
      const o = doc.objects[id];
      if (!members.has(id) || o.sticker || o.stroke.paint.kind === 'none' || !(o.stroke.width > 0)) continue;
      const m = fromTransform(o.transform);
      widths.push(o.stroke.width * Math.sqrt(Math.abs(m[0] * m[3] - m[1] * m[2])));
    }
  }
  widths.sort((a, b) => a - b);
  const line = Math.min(long * 0.03, widths[widths.length >> 1] ?? long * 0.006);

  const margin = long * 0.03 + line;
  const cell = (long + margin * 2) / GRID;
  const x = box.minX - margin;
  const y = box.minY - margin;
  const w = Math.ceil((size.w + margin * 2) / cell);
  const h = Math.ceil((size.h + margin * 2) / cell);

  // The finished drawing, cut to the grid.
  await paintRealBrush(doc).catch(() => undefined);
  const k = SKIN / (long + margin * 2);
  const only = popupOnly(doc);
  const svg = documentToSvg({ ...only, canvas: { ...only.canvas, transparent: true } }, { transparent: true, time: start, themeBack: false, themeFront: false, fun: false, tools: false });
  const crop = svg.replace(/^<svg[^>]*>/, `<svg xmlns="http://www.w3.org/2000/svg" width="${Math.round(w * cell * k)}" height="${Math.round(h * cell * k)}" viewBox="${x} ${y} ${w * cell} ${h * cell}">`);
  const img = await loadSvg(crop);

  const [small, sctx] = makeCanvas(w, h);
  sctx.drawImage(img, 0, 0, w, h);
  const drawn = alphaMask(sctx, w, h);
  if (drawn.area < 20) return null;
  const outline = fillHoles(drawn.mask, w, h);

  // White paper shows through where the drawing has no colour inside its outline.
  const [skin, kctx] = makeCanvas(w * cell * k, h * cell * k);
  const under = sctx.createImageData(w, h);
  const paper = boardColour(doc) ?? doc.canvas.background;
  sctx.fillStyle = paper;
  sctx.globalCompositeOperation = 'copy';
  sctx.fillRect(0, 0, w, h);
  const px = sctx.getImageData(0, 0, 1, 1).data;
  // A little smaller than the outline, so no paper peeks out around it.
  const inside = softBlur(outline, w, h, 1);
  for (let i = 0; i < w * h; i++) under.data.set([px[0], px[1], px[2], outline[i] && inside[i] > 0.9 && !(drawn.mask[i] && inside[i] < 0.99) ? 255 : 0], i * 4);
  sctx.globalCompositeOperation = 'source-over';
  sctx.putImageData(under, 0, 0);
  kctx.drawImage(small, 0, 0, skin.width, skin.height);
  kctx.drawImage(img, 0, 0, skin.width, skin.height);

  // Every coloured part, from the bottom up.
  const parts: PartMask[] = [];
  let last = performance.now();
  const rest = async () => {
    if (performance.now() - last < 14) return;
    await new Promise((r) => setTimeout(r, 0));
    last = performance.now();
  };
  for (const lid of doc.layerOrder)
    for (const id of doc.layers[lid].objectIds ?? []) {
      const o = doc.objects[id];
      if (!members.has(id) || o.sticker || o.fill.kind === 'none') continue;
      const m = fromTransform(o.transform);
      sctx.setTransform(1, 0, 0, 1, 0, 0);
      sctx.clearRect(0, 0, w, h);
      sctx.setTransform(1 / cell, 0, 0, 1 / cell, -x / cell, -y / cell);
      sctx.transform(m[0], m[1], m[2], m[3], m[4], m[5]);
      sctx.fillStyle = '#000';
      sctx.fill(new Path2D(toSvgPathData(o.geometry)), o.fillRule);
      parts.push(alphaMask(sctx, w, h));
      await rest();
    }
  const steps = popupHeights(outline, parts, w, h, line / cell);
  let s = steps.next();
  while (!s.done) {
    await rest();
    s = steps.next();
  }
  return { x, y, cell, w, h, heights: s.value.map((v) => v * cell), outline, skin, size };
}

/** Makes the toy for this picture (once). Does nothing when the pop-up is off. */
export function preparePopup(doc: ProjectDocument): Promise<void> {
  if (!popupOn(doc) || isPopupReady(doc)) return Promise.resolve();
  if (job && job.doc.objects === doc.objects && job.doc.layers === doc.layers && job.doc.theme === doc.theme && job.doc.canvas === doc.canvas) return job.done;
  const mine: Job = { doc, done: Promise.resolve() };
  job = mine;
  mine.done = (async () => {
    const [three, env] = await Promise.all([import('three'), import('three/examples/jsm/environments/RoomEnvironment.js')]);
    THREE = three;
    room = env.RoomEnvironment;
    const made = await buildShape(doc);
    // A newer picture may have been asked for in the meantime.
    if (job !== mine || !made) return;
    shape = made;
    setPopupReady(doc);
  })();
  mine.done.catch(() => {
    if (job === mine) job = null;
  });
  return mine.done;
}

/** One WebGL canvas that shows the toy. The editor and each export have their own. */
export class PopupStage {
  readonly canvas: HTMLCanvasElement;
  private renderer: Three.WebGLRenderer;
  private scene: Three.Scene;
  private camera: Three.PerspectiveCamera;
  private env: Three.Texture;
  private built: ToyShape | null = null;
  private junk: { dispose(): void }[] = [];
  private toy!: Three.Group;
  private ghost!: Three.Mesh;
  private shadows: Three.Mesh[] = [];
  private uniforms!: { uPuff: { value: number }; uLit: { value: number }; uTurn: { value: Three.Matrix3 } };

  constructor() {
    const T = THREE!;
    this.renderer = new T.WebGLRenderer({ antialias: true, alpha: true, preserveDrawingBuffer: true });
    this.renderer.setPixelRatio(1);
    this.canvas = this.renderer.domElement;
    this.scene = new T.Scene();
    this.camera = new T.PerspectiveCamera(30, 1, 1, 1000);
    const pm = new T.PMREMGenerator(this.renderer);
    this.env = pm.fromScene(new room!(), 0.04).texture;
    pm.dispose();
    this.scene.environment = this.env;
    this.scene.environmentIntensity = 0.8;
    const key = new T.DirectionalLight('#fff6e6', 2.1);
    key.position.set(-900, 1300, 1500);
    const fill = new T.DirectionalLight('#eef3ff', 1.15);
    fill.position.set(1200, -200, 900);
    this.scene.add(key, fill);
  }

  private build(s: ToyShape) {
    const T = THREE!;
    this.junk.forEach((j) => j.dispose());
    this.junk = [];
    if (this.toy) this.scene.remove(this.toy, this.ghost, ...this.shadows);
    const keep = <X extends { dispose(): void }>(x: X) => (this.junk.push(x), x);
    const { w, h, cell, heights: H, outline } = s;

    const skin = keep(new T.CanvasTexture(s.skin));
    skin.colorSpace = T.SRGBColorSpace;
    skin.anisotropy = 4;
    this.uniforms = { uPuff: { value: 0 }, uLit: { value: 0 }, uTurn: { value: new T.Matrix3() } };
    const mat = keep(new T.MeshPhysicalMaterial({ map: skin, roughness: 0.45, clearcoat: 0.55, clearcoatRoughness: 0.22, side: T.DoubleSide, alphaTest: 0.5, alphaToCoverage: true }));
    mat.onBeforeCompile = (sh) => {
      Object.assign(sh.uniforms, this.uniforms);
      sh.vertexShader = sh.vertexShader
        .replace('#include <common>', '#include <common>\nattribute vec3 grad; varying vec3 vGrad; uniform float uPuff;')
        .replace('#include <begin_vertex>', 'vec3 transformed = vec3(position.xy, position.z * uPuff); vGrad = grad;');
      sh.fragmentShader = sh.fragmentShader
        .replace('#include <common>', '#include <common>\nvarying vec3 vGrad; uniform float uPuff, uLit; uniform mat3 uTurn;')
        // The slope of the height map gives the direction of the surface.
        .replace(
          '#include <normal_fragment_begin>',
          'vec3 toEye = normalize(vViewPosition); vec3 normal = normalize(uTurn * normalize(vec3(-vGrad.xy * uPuff, 1.0))); if (dot(normal, toEye) < 0.0) normal = normalize(normal - 1.02 * dot(normal, toEye) * toEye); vec3 nonPerturbedNormal = normal;',
        )
        // Flat colours at first (just like the drawing), then lit, with soft shade in the creases. Too bright turns to white, not to another colour.
        .replace('#include <opaque_fragment>', 'vec3 lit = mix(diffuseColor.rgb, outgoingLight, 0.85) * mix(1.0, vGrad.z, uPuff); float top = max(lit.r, max(lit.g, lit.b)); if (top > 1.0) lit = mix(lit / top, vec3(1.0), min(0.6, (top - 1.0) * 0.4)); outgoingLight = mix(diffuseColor.rgb, lit, uLit);\n#include <opaque_fragment>');
    };

    const wide = softBlur(H, w, h, Math.max(2, Math.round(GRID / 45)));
    const crease = 7 / Math.max(s.size.w, s.size.h);
    const surface = (depth: number) => {
      const n = w * h;
      const pos = new Float32Array(n * 3);
      const uv = new Float32Array(n * 2);
      const grad = new Float32Array(n * 3);
      const normal = new Float32Array(n * 3);
      const index: number[] = [];
      for (let y = 0; y < h; y++)
        for (let x = 0; x < w; x++) {
          const i = y * w + x;
          pos.set([(x + 0.5 - w / 2) * cell, (h / 2 - y - 0.5) * cell, H[i] * depth], i * 3);
          uv.set([(x + 0.5) / w, 1 - (y + 0.5) / h], i * 2);
          normal[i * 3 + 2] = 1;
          if (x > 0 && y > 0 && x < w - 1 && y < h - 1)
            grad.set([((H[i + 1] - H[i - 1]) / (2 * cell)) * depth, ((H[i - w] - H[i + w]) / (2 * cell)) * depth, Math.max(0.8, Math.min(1, 1 - (wide[i] - H[i]) * crease))], i * 3);
          if (x < w - 1 && y < h - 1 && (H[i] || H[i + 1] || H[i + w] || H[i + w + 1])) index.push(i, i + w, i + 1, i + 1, i + w, i + w + 1);
        }
      const g = keep(new T.BufferGeometry());
      g.setAttribute('position', new T.BufferAttribute(pos, 3));
      g.setAttribute('uv', new T.BufferAttribute(uv, 2));
      g.setAttribute('normal', new T.BufferAttribute(normal, 3));
      g.setAttribute('grad', new T.BufferAttribute(grad, 3));
      g.setIndex(index);
      const mesh = new T.Mesh(g, mat);
      mesh.frustumCulled = false;
      mesh.renderOrder = 5;
      const { uTurn } = this.uniforms;
      mesh.onBeforeRender = () => void uTurn.value.copy(mesh.normalMatrix);
      return mesh;
    };
    this.toy = new T.Group();
    this.toy.add(surface(1), surface(-0.45));

    // Shadows (a sharp one and a soft one) and the pale place it came from.
    const pad = Math.round(GRID * 0.2);
    const sw = w + pad * 2;
    const sh = h + pad * 2;
    const flat = (r: number, rgb: [number, number, number]) => {
      const a = new Float32Array(sw * sh);
      for (let y = 0; y < h; y++) a.set(Float32Array.from(outline.subarray(y * w, y * w + w)), (y + pad) * sw + pad);
      const soft = softBlur(a, sw, sh, r);
      const [c, ctx] = makeCanvas(sw, sh);
      const im = ctx.createImageData(sw, sh);
      for (let i = 0; i < sw * sh; i++) im.data.set([...rgb, soft[i] * 255], i * 4);
      ctx.putImageData(im, 0, 0);
      const tex = keep(new T.CanvasTexture(c));
      tex.colorSpace = T.SRGBColorSpace;
      const m = new T.Mesh(keep(new T.PlaneGeometry(sw * cell, sh * cell)), keep(new T.MeshBasicMaterial({ map: tex, transparent: true, depthWrite: false })));
      m.renderOrder = r === 1 ? 1 : 2;
      return m;
    };
    this.ghost = flat(1, [120, 126, 150]);
    this.shadows = [flat(4, [0, 0, 0]), flat(14, [0, 0, 0])];
    this.scene.add(this.ghost, ...this.shadows, this.toy);
    this.built = s;
  }

  /** Draws the toy `e` seconds into the pop-up, as big as the page at `width` × `height` px. */
  render(doc: ProjectDocument, e: number, width: number, height: number): HTMLCanvasElement {
    const s = shape!;
    if (this.built !== s) this.build(s);
    if (this.canvas.width !== width || this.canvas.height !== height) this.renderer.setSize(width, height, false);
    const { width: W, height: H } = doc.canvas;
    const cam = this.camera;
    const far = H / 2 / Math.tan((15 * Math.PI) / 180);
    cam.aspect = W / H;
    cam.near = far * 0.2;
    cam.far = far * 2;
    cam.position.set(0, 0, far);
    cam.updateProjectionMatrix();

    const p = popupPose(e);
    const long = Math.max(s.size.w, s.size.h);
    const cx = s.x + (s.w * s.cell) / 2 - W / 2;
    const cy = H / 2 - s.y - (s.h * s.cell) / 2;
    // A picture as big as the page gets a little smaller, so it can move without being cut off.
    const fit = Math.min(1, (W * 0.8) / s.size.w, (H * 0.72) / s.size.h);
    const scale = 1 + (fit - 1) * p.settle;
    const z = p.z * long * scale;
    // Nearer to the eye it looks bigger. Move it towards the middle only as much as it needs.
    const near = far / (far - z);
    const hold = (at: number, half: number, size: number) => {
      const free = Math.max(0, (half * 0.92) / near - (size * scale) / 2);
      return at + (Math.max(-free, Math.min(free, at)) - at) * p.settle;
    };
    const tx = hold(cx, W / 2, s.size.w);
    const ty = hold(cy, H / 2, s.size.h);
    // The jump stays on the page.
    const y = Math.min(p.y * long * scale, Math.max(0, (H * 0.485) / near - (s.size.h * scale) / 2 - ty));
    this.toy.position.set(tx, ty + y, z + 1);
    this.toy.rotation.set(p.pitch, p.yaw, p.roll);
    this.toy.scale.set(scale * (1 + p.squash), scale * (1 - p.squash), scale);
    this.uniforms.uPuff.value = p.puff;
    this.uniforms.uLit.value = p.lit;
    this.ghost.position.set(cx, cy, 0);
    (this.ghost.material as Three.MeshBasicMaterial).opacity = 0.2 * p.lit;
    const away = Math.min(1, p.z / 0.24);
    this.shadows.forEach((m, i) => {
      m.position.set(this.toy.position.x + z * 0.28, ty - z * 0.42, 0);
      m.scale.set(scale * Math.cos(p.yaw * 0.9), scale * (1 - p.squash * 0.6), 1);
      m.rotation.z = p.roll;
      (m.material as Three.MeshBasicMaterial).opacity = (i ? away : 1 - away) * 0.42 * p.shadow;
    });
    this.renderer.render(this.scene, cam);
    return this.canvas;
  }

  dispose() {
    this.junk.forEach((j) => j.dispose());
    this.env.dispose();
    this.renderer.dispose();
    this.renderer.forceContextLoss();
  }
}
