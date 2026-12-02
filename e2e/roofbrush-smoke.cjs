/**
 * Roof brush test: a house with a thin "Λ" roof over the wall and attic window.
 * While the brush paints the roof, the brush tip must stay on the roof (never
 * over the wall or the window under it), and roof colour must never show
 * outside the roof. Saves e2e/roofbrush-*.png (frames with the hand).
 */
const { chromium } = require('playwright');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const BASE = process.env.BASE_URL || 'http://localhost:4173';
const INSIDE = `(rings, p) => { let k = false; for (const r of rings) for (let i = 0, j = r.length - 1; i < r.length; j = i++) { const a = r[i], b = r[j]; if (a.y > p.y !== b.y > p.y && p.x < ((b.x - a.x) * (p.y - a.y)) / (b.y - a.y) + a.x) k = !k; } return k; }`;
const HOUSE = {
  prodraw: 'ai-drawing',
  name: 'Roof test house',
  width: 1000,
  height: 1000,
  parts: [
    { name: 'grass', color: '#2eb82e', d: 'M30 845 L970 845 L970 960 L30 960 Z' },
    { name: 'wall', color: '#f5ec9f', d: 'M210 830 L210 430 L500 180 L790 430 L790 830 Z' },
    { name: 'roof', color: '#c8433b', d: 'M110 450 L500 100 L890 450 L813 450 L500 180 L187 450 Z' },
    { name: 'attic window', color: '#ffffff', d: 'M445 400 L445 320 C445 290 470 265 500 265 C530 265 555 290 555 320 L555 400 Z' },
    { name: 'step', color: '#8b5a2b', d: 'M180 805 L820 805 L820 850 L180 850 Z' },
  ],
};
(async () => {
  const browser = await chromium.launch();
  const ctx = await browser.newContext({ viewport: { width: 1440, height: 900 }, permissions: ['clipboard-read', 'clipboard-write'] });
  const page = await ctx.newPage();
  const errors = [];
  page.on('pageerror', (e) => errors.push(String(e)));
  await page.goto(BASE);
  await page.waitForSelector('.workspace');
  await page.waitForTimeout(400);
  await page.click('[data-testid=new-button]');
  await page.click('[data-testid=new-ai]');
  await page.fill('[data-testid=ai-answer]', JSON.stringify(HOUSE));
  await page.click('[data-testid=ai-open]');
  await page.waitForTimeout(600);

  const info = await page.evaluate(() => {
    const P = window.prodraw;
    const d = P.documentStore.getState().doc;
    const colId = d.layerOrder.find((id) => d.layers[id].steps === 'colours');
    const { items } = P.drawAnim.drawSchedule(d, d.layers[colId]);
    const roof = Object.values(d.objects).find((o) => o.name === 'roof' && d.layers[colId].objectIds.includes(o.id));
    const it = items.find((i) => i.objectId === roof.id);
    return { id: roof.id, from: it.fillStart, to: it.fillEnd, style: d.layers[colId].drawAnim.fillStyle, W: d.canvas.width };
  });
  console.log(info);
  assert.equal(info.style, 'brush', 'colours are painted with the brush');

  const shots = [];
  let offRoof = 0;
  let tips = 0;
  for (let k = 1; k < 40; k++) {
    const f = k / 40;
    const t = info.from + (info.to - info.from) * f;
    const res = await page.evaluate(
      async ({ t, f, id }) => {
        const P = window.prodraw;
        const d = P.documentStore.getState().doc;
        const o = d.objects[id];
        const sc = P.drawAnim.scribbleFor(o);
        const tip = P.drawAnim.pointAlong(sc, f);
        const lifted = [...(sc.lifts ?? [sc.lift])].some((i) => sc.cum[i - 1] < f * sc.length && f * sc.length < sc.cum[i]);
        const c = await P.renderComposite(d, { time: t, noCache: true });
        const png = c.toDataURL('image/png');
        return { tip, lifted, png };
      },
      { t, f, id: info.id },
    );
    // On-roof test against the roof outline in the document (objectRings in world space).
    const on = await page.evaluate(({ id, tip, INSIDE }) => {
      const P = window.prodraw;
      const inside = eval(INSIDE);
      const d = P.documentStore.getState().doc;
      const o = d.objects[id];
      return inside(P.drawAnim.objectRings(o).map((r) => r.pts), tip);
    }, { id: info.id, tip: res.tip, INSIDE });
    if (!res.lifted) {
      tips++;
      if (!on) offRoof++;
    }
    if ([8, 16, 24, 32].includes(k)) shots.push(res.png);
  }
  console.log(`brush tip off the roof while painting: ${offRoof}/${tips}`);
  assert.equal(offRoof, 0, 'brush tip leaves the roof while painting it');

  // Roof colour never shows outside the roof (hand and palette off, so only paint is seen).
  const leak = await page.evaluate(async ({ id, INSIDE }) => {
    const P = window.prodraw;
    const inside = eval(INSIDE);
    const st = P.documentStore.getState();
    const colId = st.doc.layerOrder.find((l) => st.doc.layers[l].steps === 'colours');
    st.apply('No hand', (x) => ({ ...x, layers: { ...x.layers, [colId]: { ...x.layers[colId], drawAnim: { ...x.layers[colId].drawAnim, hand: false, palette: false } } } }));
    const d = P.documentStore.getState().doc;
    const to = P.drawAnim.drawSchedule(d, d.layers[colId]).items.find((i) => i.objectId === id).fillEnd;
    const rings = P.drawAnim.objectRings(d.objects[id]).map((r) => r.pts);
    const c = await P.renderComposite(d, { time: to + 0.01, noCache: true });
    const g = c.getContext('2d');
    const { width, height } = c;
    const data = g.getImageData(0, 0, width, height).data;
    let bad = 0;
    for (let y = 0; y < height; y += 3)
      for (let x = 0; x < width; x += 3) {
        const i = (y * width + x) * 4;
        const [r, gg, b] = [data[i], data[i + 1], data[i + 2]];
        if (Math.abs(r - 0xc8) < 12 && Math.abs(gg - 0x43) < 12 && Math.abs(b - 0x3b) < 12) {
          // Roof red: must be inside the roof (allow 6px for anti-aliasing at the edge).
          let near = false;
          for (const [dx, dy] of [[0, 0], [6, 0], [-6, 0], [0, 6], [0, -6]]) if (inside(rings, { x: x + dx, y: y + dy })) near = true;
          if (!near) bad++;
        }
      }
    return bad;
  }, { ...info, INSIDE });
  console.log('roof colour pixels outside the roof:', leak);
  assert.equal(leak, 0, 'roof colour leaked out of the roof');

  shots.forEach((s, i) => fs.writeFileSync(`e2e/roofbrush-${i + 1}.png`, Buffer.from(s.split(',')[1], 'base64')));
  assert.deepEqual(errors, []);
  console.log('ROOF BRUSH OK');
  await browser.close();
})().catch((e) => {
  console.error(e);
  process.exit(1);
});
