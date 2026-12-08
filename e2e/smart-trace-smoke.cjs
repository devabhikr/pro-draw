/**
 * Smart hand tracing (phone, finger): over a sketch, a shaky line drawn a little
 * off the picture's line snaps onto it. A straight edge becomes exactly straight,
 * a round sun stays round. With "Snap" off, the line stays where the finger went.
 * SHOTS=dir saves screenshots.
 */
const { chromium, devices } = require('playwright');
const assert = require('node:assert/strict');
const BASE = process.env.BASE_URL || 'http://localhost:4173';
const SHOTS = process.env.SHOTS || '';
const ROOF = [{ x: 700, y: 700 }, { x: 960, y: 380 }];
const SUN = { x: 1350, y: 380, r: 110 };

(async () => {
  const browser = await chromium.launch();
  const ctx = await browser.newContext({ ...devices['Pixel 7'] });
  const page = await ctx.newPage();
  const errors = [];
  page.on('pageerror', (e) => errors.push(String(e)));
  await page.goto(BASE);
  await page.waitForSelector('.workspace');
  await page.waitForTimeout(400);
  const cdp = await ctx.newCDPSession(page);
  const toPage = async (p) => {
    const ws = await page.locator('.workspace').boundingBox();
    const s = await page.evaluate(([x, y]) => window.prodraw.viewStore.getState().toScreen({ x, y }), [p.x, p.y]);
    return { x: ws.x + s.x, y: ws.y + s.y };
  };
  const drag = async (docPts) => {
    const pts = [];
    for (const p of docPts) pts.push(await toPage(p));
    const tp = (p) => [{ x: p.x, y: p.y, id: 1, radiusX: 4, radiusY: 4, force: 0.5 }];
    await cdp.send('Input.dispatchTouchEvent', { type: 'touchStart', touchPoints: tp(pts[0]) });
    for (const p of pts.slice(1)) await cdp.send('Input.dispatchTouchEvent', { type: 'touchMove', touchPoints: tp(p) });
    await cdp.send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] });
    await page.waitForTimeout(150);
  };
  const sketch = await page.evaluate(
    ([roof, sun]) => {
      const c = document.createElement('canvas');
      c.width = 1920;
      c.height = 1080;
      const x = c.getContext('2d');
      x.fillStyle = '#fff';
      x.fillRect(0, 0, 1920, 1080);
      x.strokeStyle = '#333';
      x.lineWidth = 6;
      x.beginPath();
      x.moveTo(roof[0].x, roof[0].y);
      x.lineTo(roof[1].x, roof[1].y);
      x.stroke();
      x.beginPath();
      x.arc(sun.x, sun.y, sun.r, 0, Math.PI * 2);
      x.stroke();
      return c.toDataURL('image/png').split(',')[1];
    },
    [ROOF, SUN],
  );
  await page.click('.tool-btn[aria-label="Steps (draw by hand)"]');
  await page.waitForSelector('.steps-mode');
  await page.setInputFiles('[data-testid=sketch-input]', { name: 'sketch.png', mimeType: 'image/png', buffer: Buffer.from(sketch, 'base64') });
  await page.waitForTimeout(800);
  await page.click('button:has-text("Done")');
  await page.evaluate(() => {
    const v = window.prodraw.viewStore.getState();
    const z = Math.min(v.viewportW / 1000, v.viewportH / 800);
    window.prodraw.viewStore.setState({ zoom: z, panX: v.viewportW / 2 - 1030 * z, panY: v.viewportH / 2 - 520 * z });
  });
  await page.waitForTimeout(200);
  assert.equal(await page.getByTestId('steps-snap').getAttribute('aria-pressed'), 'true', 'snap is on by default');

  // A shaky roof line, 9 px to one side of the sketch line.
  const nx = 320 / Math.hypot(260, 320), ny = 260 / Math.hypot(260, 320);
  const shakyRoof = Array.from({ length: 41 }, (_, i) => {
    const t = i / 40;
    return { x: ROOF[0].x + (ROOF[1].x - ROOF[0].x) * t + nx * 9 + Math.sin(i * 1.7) * 4, y: ROOF[0].y + (ROOF[1].y - ROOF[0].y) * t + ny * 9 + Math.cos(i * 1.3) * 4 };
  });
  // A shaky sun, a bit too big, going all the way round.
  const shakySun = Array.from({ length: 73 }, (_, i) => {
    const a = (i / 72) * Math.PI * 2 * 0.97;
    const r = SUN.r + 8 + Math.sin(i * 2.1) * 4;
    return { x: SUN.x + r * Math.cos(a), y: SUN.y + r * Math.sin(a) };
  });
  await drag(shakyRoof);
  await drag(shakySun);
  if (SHOTS) await page.screenshot({ path: `${SHOTS}/phone-smart-trace.png` });

  const lines = await page.evaluate(() => {
    const d = window.prodraw.documentStore.getState().doc;
    const L = d.layers[d.layerOrder.find((id) => d.layers[id].steps === 'lines')];
    return L.objectIds.map((id) => {
      const o = d.objects[id];
      const r = window.prodraw.drawAnim.objectRings(o)[0];
      return { closed: o.geometry.closed, anchors: o.geometry.anchors.length, pts: r.pts };
    });
  });
  assert.equal(lines.length, 2);
  // Roof: exactly straight (2 anchors) and on the sketch line.
  const roof = lines[0];
  assert.equal(roof.closed, false);
  assert.equal(roof.anchors, 2, `roof is one straight line (${roof.anchors} anchors)`);
  const distToRoof = (p) => Math.abs((ROOF[1].x - ROOF[0].x) * (ROOF[0].y - p.y) - (ROOF[0].x - p.x) * (ROOF[1].y - ROOF[0].y)) / Math.hypot(ROOF[1].x - ROOF[0].x, ROOF[1].y - ROOF[0].y);
  const roofErr = Math.max(...roof.pts.map(distToRoof));
  console.log('roof off by', roofErr.toFixed(2), 'px');
  assert.ok(roofErr < 2.5, `roof on the sketch line (${roofErr})`);
  // Sun: closed and round, on the sketch circle.
  const sun = lines[1];
  assert.equal(sun.closed, true, 'sun closes');
  const sunErr = Math.max(...sun.pts.map((p) => Math.abs(Math.hypot(p.x - SUN.x, p.y - SUN.y) - SUN.r)));
  console.log('sun off by', sunErr.toFixed(2), 'px');
  assert.ok(sunErr < 3, `sun on the sketch circle (${sunErr})`);

  // Snap off: the line stays where the finger went.
  await page.getByTestId('steps-snap').click();
  await drag(shakyRoof);
  const off = await page.evaluate(() => {
    const d = window.prodraw.documentStore.getState().doc;
    const L = d.layers[d.layerOrder.find((id) => d.layers[id].steps === 'lines')];
    const o = d.objects[L.objectIds.at(-1)];
    return window.prodraw.drawAnim.objectRings(o)[0].pts;
  });
  const offErr = off.reduce((s, p) => s + distToRoof(p), 0) / off.length;
  console.log('snap off: average', offErr.toFixed(2), 'px from the sketch line');
  assert.ok(offErr > 5, 'not snapped when Snap is off');

  assert.deepEqual(errors, []);
  await browser.close();
  console.log('smart trace smoke: OK');
})().catch((e) => {
  console.error(e);
  process.exit(1);
});
