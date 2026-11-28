/**
 * Cartoon trace + drawing order smoke test: a cartoon picture traces into a Lines layer
 * (centre-line strokes) above a Colours layer (fill shapes); lines draw first, then the
 * colours; the order can be picked by clicking shapes and changed by dragging in the list.
 * Set CARTOON_IMG to a PNG to trace your own picture instead of the built-in face.
 */
const { chromium } = require('playwright');
const assert = require('node:assert/strict');
const fs = require('node:fs');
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

  let buffer;
  if (process.env.CARTOON_IMG) buffer = fs.readFileSync(process.env.CARTOON_IMG);
  else {
    // A simple cartoon face: orange head with a black outline, two eyes with black pupils, a smile, a pink nose.
    const b64 = await page.evaluate(() => {
      const c = document.createElement('canvas');
      c.width = 600;
      c.height = 500;
      const x = c.getContext('2d');
      x.fillStyle = '#fff';
      x.fillRect(0, 0, 600, 500);
      x.lineWidth = 9;
      x.strokeStyle = '#151515';
      x.fillStyle = '#ff9e2c';
      x.beginPath();
      x.ellipse(300, 260, 200, 170, 0, 0, Math.PI * 2);
      x.fill();
      x.stroke();
      for (const ex of [230, 370]) {
        x.fillStyle = '#fff';
        x.beginPath();
        x.arc(ex, 220, 42, 0, Math.PI * 2);
        x.fill();
        x.stroke();
        x.fillStyle = '#111';
        x.beginPath();
        x.arc(ex + 6, 228, 22, 0, Math.PI * 2);
        x.fill();
      }
      x.fillStyle = '#f7889f';
      x.beginPath();
      x.ellipse(300, 300, 26, 16, 0, 0, Math.PI * 2);
      x.fill();
      x.lineWidth = 6;
      x.stroke();
      x.beginPath();
      x.arc(300, 330, 60, 0.2 * Math.PI, 0.8 * Math.PI);
      x.stroke();
      return c.toDataURL('image/png').split(',')[1];
    });
    buffer = Buffer.from(b64, 'base64');
  }
  await page.setInputFiles('[data-testid=import-image]', { name: 'cartoon.png', mimeType: 'image/png', buffer });
  await page.waitForTimeout(800);
  await page.click('text=Trace image…');
  await page.waitForSelector('.trace-controls .seg button.active:has-text("Cartoon")');
  await page.waitForFunction(() => /Create [1-9]/.test(document.querySelector('.modal footer .btn.primary')?.textContent || ''), null, { timeout: 30000 });
  console.log('stats', await page.textContent('.trace-stats'));
  await page.screenshot({ path: 'e2e/cartoon-dialog.png' });
  await page.click('.modal footer .btn.primary');
  await page.waitForTimeout(400);

  const info = await page.evaluate(() => {
    const d = window.prodraw.documentStore.getState().doc;
    const top = d.layers[d.layerOrder[d.layerOrder.length - 1]];
    const below = d.layers[d.layerOrder[d.layerOrder.length - 2]];
    const objs = (l) => l.objectIds.map((id) => d.objects[id]);
    return {
      top: { name: top.name, n: top.objectIds.length, open: objs(top).filter((o) => !o.geometry.closed).length, stroked: objs(top).every((o) => o.stroke.paint.kind === 'solid' && o.fill.kind === 'none'), anim: top.drawAnim },
      below: { name: below.name, n: below.objectIds.length, filled: objs(below).every((o) => o.fill.kind === 'solid' && o.stroke.paint.kind === 'none'), names: objs(below).map((o) => o.name), anim: below.drawAnim },
      lid: top.id,
      cid: below.id,
    };
  });
  console.log('lines', info.top.name, info.top.n, 'open', info.top.open, '| colours', info.below.name, info.below.n, info.below.names.slice(0, 6));
  assert.match(info.top.name, /^Lines/);
  assert.match(info.below.name, /^Colours/);
  assert.ok(info.top.n >= 3 && info.top.stroked, 'lines are strokes');
  assert.ok(info.below.n >= 3 && info.below.filled, 'colours are fills');
  assert.equal(info.top.anim.orderPreset, 'smart');
  assert.equal(info.below.anim.colourOnly, true);
  assert.equal(info.below.anim.startAfter, info.lid);

  // The timeline grew to hold lines, then colours.
  const times = await page.evaluate(() => ({ duration: window.prodraw.documentStore.getState().doc.timeline.duration }));
  assert.ok(times.duration > 3);

  // Order list and numbers on the canvas.
  await page.waitForSelector('.order-list li');
  const rows = await page.locator('.order-list li').count();
  const badges = await page.locator('.order-numbers > g').count();
  console.log('rows', rows, 'badges', badges);
  assert.equal(rows, info.top.n);
  assert.equal(badges, info.top.n);
  await page.screenshot({ path: 'e2e/cartoon-order.png' });

  // Click shapes in order: click the 3rd shape, then the 1st.
  const orderOf = () => page.evaluate((lid) => window.prodraw.documentStore.getState().doc.layers[lid].drawAnim.order, info.lid);
  const before = await orderOf();
  const badgePos = (i) =>
    page.evaluate((i) => {
      const g = document.querySelectorAll('.order-numbers > g')[i];
      const r = g.querySelector('rect').getBoundingClientRect();
      return { x: r.x + r.width / 2, y: r.y + r.height / 2 };
    }, i);
  await page.click('text=Click shapes in order');
  const p3 = await badgePos(2);
  const p1 = await badgePos(0);
  await page.mouse.click(p3.x, p3.y);
  await page.waitForTimeout(100);
  await page.mouse.click(p1.x, p1.y);
  await page.waitForTimeout(100);
  const picked = await orderOf();
  console.log('picked first two', picked.slice(0, 2), 'was', before.slice(0, 3));
  assert.equal(picked[0], before[2]);
  assert.equal(picked[1], before[0]);
  await page.keyboard.press('Escape');
  assert.equal(await page.locator('text=Click shapes in order').count(), 1);

  // Drag the first row below the third.
  await page.locator('.order-list li').nth(0).dragTo(page.locator('.order-list li').nth(2));
  await page.waitForTimeout(150);
  const dragged = await orderOf();
  console.log('after drag', dragged.slice(0, 3));
  assert.equal(dragged[2], picked[0]);
  assert.equal(dragged[0], picked[1]);
  assert.equal(await page.evaluate((lid) => window.prodraw.documentStore.getState().doc.layers[lid].drawAnim.orderPreset, info.lid), 'custom');

  // Frames: lines half drawn (no colour yet), then colours being painted.
  const setT = async (t) => {
    await page.evaluate((t) => window.prodraw.animationStore.getState().setTime(t), t);
    await page.waitForTimeout(120);
  };
  const colourPaths = (cid) => page.evaluate((cid) => document.querySelectorAll(`svg.layer-svg[data-layer="${cid}"] path`).length, cid);
  await setT(1.2);
  const early = await colourPaths(info.cid);
  await page.screenshot({ path: 'e2e/cartoon-lines.png' });
  await setT(times.duration - 0.5);
  const late = await colourPaths(info.cid);
  await page.screenshot({ path: 'e2e/cartoon-done.png' });
  console.log('colour paths early', early, 'late', late);
  assert.equal(early, 0);
  assert.ok(late >= info.below.n);

  console.log('errors', JSON.stringify(errors));
  assert.deepEqual(errors, []);
  console.log('CARTOON OK');
  await browser.close();
})().catch((e) => {
  console.error(e);
  process.exit(1);
});
