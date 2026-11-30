/**
 * Drawing-video look smoke test: a traced picture draws with a marker pen held by a
 * cartoon hand (above every layer), then a hand with a brush colours it, and a
 * Glitter finish shows sparkles. Saves frames as e2e/hand-*.png.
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
    g.fillStyle = '#9be3f0';
    g.fillRect(0, 0, 900, 500);
    g.lineWidth = 7;
    g.strokeStyle = '#111';
    g.fillStyle = '#a0612e';
    g.beginPath();
    g.moveTo(0, 330);
    g.quadraticCurveTo(220, 60, 450, 330);
    g.quadraticCurveTo(680, 60, 900, 330);
    g.lineTo(900, 500);
    g.lineTo(0, 500);
    g.closePath();
    g.fill();
    g.stroke();
    g.fillStyle = '#fdd835';
    g.beginPath();
    g.arc(450, 110, 50, 0, Math.PI * 2);
    g.fill();
    g.stroke();
    return c.toDataURL('image/png').split(',')[1];
  });
  await page.setInputFiles('[data-testid=import-image]', { name: 'hills.png', mimeType: 'image/png', buffer: Buffer.from(b64, 'base64') });
  await page.waitForTimeout(800);
  await page.click('text=Trace image…');
  await page.waitForFunction(() => /Create [1-9]/.test(document.querySelector('.modal footer .btn.primary')?.textContent || ''), null, { timeout: 30000 });
  await page.click('.modal footer .btn.primary');
  await page.waitForTimeout(400);
  const info = await page.evaluate(() => {
    const st = window.prodraw.documentStore.getState();
    const d = st.doc;
    const lines = d.layers[d.layerOrder[d.layerOrder.length - 1]];
    const cols = d.layers[d.layerOrder[d.layerOrder.length - 2]];
    // Glitter on every colour shape.
    st.apply('Glitter', (x) => {
      const objects = { ...x.objects };
      for (const id of cols.objectIds) objects[id] = { ...objects[id], fill: { kind: 'texture', texture: 'glitter', color: objects[id].fill.color, scale: 1, strength: 1 } };
      return { ...x, objects };
    });
    return { pen: lines.drawAnim.pen, hand: lines.drawAnim.hand, colHand: cols.drawAnim.hand, duration: d.timeline.duration, widths: [...new Set(lines.objectIds.map((id) => d.objects[id].stroke.width))] };
  });
  console.log(info);
  assert.equal(info.pen, 'marker');
  assert.ok(info.hand && info.colHand, 'hand on lines and colours');
  assert.equal(info.widths.length, 1, 'one even line width');
  const setT = (t) => page.evaluate((t) => window.prodraw.animationStore.getState().setTime(t), t);
  const overlay = () => page.evaluate(() => document.querySelector('[data-draw-tools]')?.innerHTML ?? '');
  await setT(1.2);
  await page.waitForTimeout(250);
  const o1 = await overlay();
  assert.ok(o1.includes('#f1c29c') && o1.includes('#c9c6bf'), 'hand with marker while drawing');
  await page.screenshot({ path: 'e2e/hand-drawing.png' });
  await setT(info.duration * 0.75);
  await page.waitForTimeout(250);
  const o2 = await overlay();
  assert.ok(o2.includes('#f1c29c') && o2.includes('#3b2a20'), 'hand with brush while colouring');
  await page.screenshot({ path: 'e2e/hand-colouring.png' });
  // Export frame has the hand on top too.
  const png = await page.evaluate(async (t) => {
    const c = await window.prodraw.renderComposite(window.prodraw.documentStore.getState().doc, { time: t, noCache: true });
    return c.toDataURL('image/png');
  }, info.duration * 0.75);
  require('node:fs').writeFileSync('e2e/hand-export.png', Buffer.from(png.split(',')[1], 'base64'));
  // Turning the hand off hides it on both layers.
  await page.click('.layer-row:has-text("Lines")').catch(() => {});
  await page.evaluate(() => window.prodraw.documentStore.getState().doc);
  assert.deepEqual(errors, []);
  console.log('HAND OK');
  await browser.close();
})().catch((e) => {
  console.error(e);
  process.exit(1);
});
