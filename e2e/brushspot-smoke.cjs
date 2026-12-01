/**
 * Brush spot test: while the brush paints a shape, colour must show only where
 * the brush has already been. Paint must never appear ahead of the brush.
 * Traces a yellow pentagon, then checks the export frame at many moments.
 * Saves e2e/brushspot-*.png.
 */
const { chromium } = require('playwright');
const assert = require('node:assert/strict');
const BASE = process.env.BASE_URL || 'http://localhost:4173';
(async () => {
  const browser = await chromium.launch();
  const page = await browser.newPage({ viewport: { width: 1440, height: 900 } });
  const errors = [];
  page.on('pageerror', (e) => errors.push(String(e)));
  page.on('console', (m) => m.type() === 'error' && errors.push(m.text()));
  await page.goto(BASE);
  await page.waitForSelector('.workspace');
  await page.waitForTimeout(400);
  const b64 = await page.evaluate(() => {
    const c = document.createElement('canvas');
    c.width = 900;
    c.height = 500;
    const g = c.getContext('2d');
    g.fillStyle = '#ffffff';
    g.fillRect(0, 0, 900, 500);
    g.lineWidth = 6;
    g.strokeStyle = '#111';
    g.fillStyle = '#f7c948';
    g.beginPath();
    g.moveTo(260, 200);
    g.lineTo(470, 90);
    g.lineTo(640, 210);
    g.lineTo(580, 420);
    g.lineTo(270, 420);
    g.closePath();
    g.fill();
    g.stroke();
    return c.toDataURL('image/png').split(',')[1];
  });
  await page.setInputFiles('[data-testid=import-image]', { name: 'pentagon.png', mimeType: 'image/png', buffer: Buffer.from(b64, 'base64') });
  await page.waitForTimeout(800);
  await page.click('text=Trace image…');
  await page.waitForFunction(() => /Create [1-9]/.test(document.querySelector('.modal footer .btn.primary')?.textContent || ''), null, { timeout: 30000 });
  await page.click('.modal footer .btn.primary');
  await page.waitForTimeout(400);

  // Brush style, no hand (so the hand does not hide the picture), then find the biggest colour shape.
  const info = await page.evaluate(() => {
    const P = window.prodraw;
    const st = P.documentStore.getState();
    let d = st.doc;
    const colId = d.layerOrder[d.layerOrder.length - 2];
    st.apply('No hand', (x) => ({ ...x, layers: { ...x.layers, [colId]: { ...x.layers[colId], drawAnim: { ...x.layers[colId].drawAnim, fillStyle: 'brush', hand: false } } } }));
    d = P.documentStore.getState().doc;
    const cols = d.layers[colId];
    const { items } = P.drawAnim.drawSchedule(d, cols);
    let best = null;
    for (const it of items) {
      const o = d.objects[it.objectId];
      if (it.fillEnd <= it.fillStart || o.fill.kind === 'none') continue;
      const sc = P.drawAnim.scribbleFor(o);
      if (!best || sc.length > best.len) best = { id: o.id, len: sc.length, it };
    }
    const sc = P.drawAnim.scribbleFor(d.objects[best.id]);
    return { ...best, width: sc.width, scale: 1, W: d.canvas.width, H: d.canvas.height };
  });
  console.log({ id: info.id, len: Math.round(info.len), width: info.width, from: info.it.fillStart, to: info.it.fillEnd });

  let worst = 0;
  for (const f of [0.15, 0.3, 0.45, 0.6, 0.75, 0.9]) {
    const t = info.it.fillStart + (info.it.fillEnd - info.it.fillStart) * f;
    const res = await page.evaluate(
      async ({ t, f, id }) => {
        const P = window.prodraw;
        const d = P.documentStore.getState().doc;
        const o = d.objects[id];
        const sc = P.drawAnim.scribbleFor(o);
        const c = await P.renderComposite(d, { time: t, noCache: true });
        const g = c.getContext('2d');
        const tip = P.drawAnim.pointAlong(sc, f);
        // Points the brush has not reached yet, far from every point it already passed.
        const done = [];
        for (let k = 0; k <= 200; k++) done.push(P.drawAnim.pointAlong(sc, (f * k) / 200));
        let ahead = 0;
        let paintedAhead = 0;
        for (let k = 1; k <= 60; k++) {
          const p = P.drawAnim.pointAlong(sc, f + ((1 - f) * k) / 60);
          const near = Math.min(...done.map((q) => Math.hypot(q.x - p.x, q.y - p.y)));
          if (near < sc.width * 0.8 || Math.hypot(p.x - tip.x, p.y - tip.y) < 110) continue;
          ahead++;
          const [r, gg, b] = g.getImageData(Math.round(p.x), Math.round(p.y), 1, 1).data;
          if (r > 200 && gg > 150 && b < 140) paintedAhead++;
        }
        return { ahead, paintedAhead, png: f === 0.45 ? c.toDataURL('image/png') : null };
      },
      { t, f, id: info.id },
    );
    console.log(`f=${f}: ${res.paintedAhead}/${res.ahead} points ahead of the brush already painted`);
    if (res.png) require('node:fs').writeFileSync('e2e/brushspot-mid.png', Buffer.from(res.png.split(',')[1], 'base64'));
    if (res.ahead) worst = Math.max(worst, res.paintedAhead / res.ahead);
  }
  assert.ok(worst < 0.05, `colour shows ahead of the brush (${Math.round(worst * 100)}%)`);
  assert.deepEqual(errors, []);
  console.log('BRUSH SPOT OK');
  await browser.close();
})().catch((e) => {
  console.error(e);
  process.exit(1);
});
