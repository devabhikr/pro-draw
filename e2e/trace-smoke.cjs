/** Import + trace smoke test: PNG and SVG import to reference layers, tracing to editable compound paths, undo, persistence. */
const { chromium } = require('playwright');
const assert = require('node:assert/strict');
const BASE = process.env.BASE_URL || 'http://localhost:4173';
(async () => {
  const browser = await chromium.launch();
  const page = await browser.newPage({ viewport: { width: 1440, height: 900 } });
  // This test uses tools that are hidden until "All tools" is on.
  await page.addInitScript(() => localStorage.setItem('prodraw.prefs.v1', JSON.stringify({ ...JSON.parse(localStorage.getItem('prodraw.prefs.v1') || '{}'), allTools: true })));
  const errors = [];
  page.on('pageerror', (e) => errors.push(String(e)));
  page.on('console', (m) => m.type() === 'error' && errors.push(m.text()));
  await page.goto(BASE);
  await page.waitForSelector('.workspace'); await page.waitForTimeout(400);
  const state = () => page.evaluate(() => { const d = window.prodraw.documentStore.getState().doc; return d.layerOrder.map((id) => ({ type: d.layers[id].type, name: d.layers[id].name, visible: d.layers[id].visible, n: d.layers[id].objectIds.length })); });

  // A test PNG: a black ring (shape with a hole) and a red square, 400×300.
  const b64 = await page.evaluate(() => {
    const c = document.createElement('canvas'); c.width = 400; c.height = 300; const x = c.getContext('2d');
    x.fillStyle = '#fff'; x.fillRect(0, 0, 400, 300);
    x.fillStyle = '#000'; x.beginPath(); x.arc(110, 150, 80, 0, Math.PI * 2); x.arc(110, 150, 40, 0, Math.PI * 2, true); x.fill();
    x.fillStyle = '#d00000'; x.fillRect(240, 90, 120, 120);
    return c.toDataURL('image/png').split(',')[1];
  });
  await page.setInputFiles('[data-testid=import-image]', { name: 'ring.png', mimeType: 'image/png', buffer: Buffer.from(b64, 'base64') });
  await page.waitForTimeout(600);
  let s = await state(); console.log('after import', s);
  assert.equal(s[s.length - 1].type, 'reference');
  assert.equal(s[s.length - 1].name, 'ring');

  // Trace via the Layers panel button.
  await page.click('text=Trace image…');
  await page.waitForSelector('.trace-preview svg path', { timeout: 10000 });
  // This test checks the filled-shapes tracer ("Colours"); cartoon-smoke.cjs covers the default Cartoon mode.
  await page.click('.trace-controls .seg button:has-text("Colours")');
  await page.waitForTimeout(300);
  await page.waitForFunction(() => /Create [1-9]/.test(document.querySelector('.modal footer .btn.primary')?.textContent || ''), null, { timeout: 10000 });
  const label = await page.textContent('.modal footer .btn.primary'); console.log('button', label);
  await page.screenshot({ path: 'e2e/trace-dialog.png' });
  await page.click('.modal footer .btn.primary');
  await page.waitForTimeout(300);
  s = await state(); console.log('after trace', s);
  const traced = s[s.length - 1];
  assert.equal(traced.type, 'vector'); assert.equal(traced.n, 2); assert.equal(s[s.length - 2].visible, false);
  const shapes = await page.evaluate(() => { const d = window.prodraw.documentStore.getState().doc; const l = d.layers[d.layerOrder[d.layerOrder.length - 1]]; return l.objectIds.map((id) => { const o = d.objects[id]; return { holes: o.geometry.holes?.length ?? 0, anchors: o.geometry.anchors.length, fill: o.fill.color, rule: o.fillRule }; }); });
  console.log('shapes', shapes);
  const ring = shapes.find((x) => x.holes === 1); assert.ok(ring, 'ring traced with a hole'); assert.equal(ring.rule, 'evenodd');
  const sq = shapes.find((x) => x.holes === 0); assert.ok(sq && /^#[c-f]/i.test(sq.fill), 'square keeps its red colour');
  // Shapes render as SVG paths in the scene, and the hole is really empty (hit test).
  assert.ok((await page.locator('.layer-svg path').count()) >= 2);
  const hits = await page.evaluate(() => {
    const d = window.prodraw.documentStore.getState().doc; const W = d.canvas.width, H = d.canvas.height; const s = Math.min(W / 400, H / 300, 1);
    const toDoc = (x, y) => ({ x: (W - 400 * s) / 2 + x * s, y: (H - 300 * s) / 2 + y * s });
    const lid = d.layerOrder[d.layerOrder.length - 1];
    const paths = [...document.querySelectorAll(`svg.layer-svg[data-layer="${lid}"] path`)];
    const inFill = (p) => paths.some((el) => { const m = el.getCTM(); const svg = el.ownerSVGElement; const pt = svg.createSVGPoint(); pt.x = p.x; pt.y = p.y; const sc = svg.getScreenCTM(); const local = pt.matrixTransform(el.transform.baseVal.consolidate()?.matrix.inverse() ?? svg.createSVGMatrix()); return el.isPointInFill(local); });
    return { ringBody: inFill(toDoc(110, 90)), hole: inFill(toDoc(110, 150)), square: inFill(toDoc(300, 150)) };
  });
  console.log('hits', hits); assert.equal(hits.ringBody, true); assert.equal(hits.hole, false); assert.equal(hits.square, true);

  // Undo removes the traced layer in one step.
  await page.keyboard.press('Control+z'); s = await state(); assert.equal(s[s.length - 1].type, 'reference');
  await page.keyboard.press('Control+Shift+z'); s = await state(); assert.equal(s[s.length - 1].n, 2);

  // SVG import.
  const svg = '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 100 100"><circle cx="50" cy="50" r="40" fill="#0060ff"/></svg>';
  await page.setInputFiles('[data-testid=import-image]', { name: 'dot.svg', mimeType: 'image/svg+xml', buffer: Buffer.from(svg) });
  await page.waitForTimeout(600);
  s = await state(); console.log('toasts', await page.evaluate(() => [...document.querySelectorAll('.toast')].map((t) => t.textContent))); assert.ok(s.some((l) => l.name === 'dot' && l.type === 'reference'));
  const center = await page.evaluate(() => { const d = window.prodraw.documentStore.getState().doc; const c = document.querySelector(`canvas.layer-canvas[data-layer="${d.layerOrder.find((id) => d.layers[id].name === 'dot')}"]`); return Array.from(c.getContext('2d').getImageData(d.canvas.width / 2, d.canvas.height / 2, 1, 1).data); });
  console.log('svg centre', center); assert.ok(center[2] > 200 && center[3] > 200);

  // Persistence.
  await page.keyboard.press('Control+s'); await page.waitForTimeout(800);
  await page.screenshot({ path: 'e2e/trace.png' });
  await page.reload(); await page.waitForSelector('.workspace'); await page.waitForTimeout(1200);
  s = await state(); console.log('after reload', s);
  assert.equal(s.filter((l) => l.type === 'reference').length, 2);
  assert.ok(s.some((l) => l.type === 'vector' && l.n === 2));
  console.log('errors', JSON.stringify(errors)); assert.deepEqual(errors, []);
  console.log('TRACE OK');
  await browser.close();
})().catch((e) => { console.error(e); process.exit(1); });
