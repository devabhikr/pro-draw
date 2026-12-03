/**
 * Glitter: trace the test house, give the wall and roof the Glitter finish, then
 * check the sparkle, shine and star pop after each is coloured (and that it can be
 * turned off in the Theme panel). Saves frames as e2e/glitter-*.png.
 */
const { chromium } = require('playwright');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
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
  const svg = fs.readFileSync(path.join(__dirname, 'fixtures/cartoon-house.svg'), 'utf8');
  const b64 = await page.evaluate(async (svg) => {
    const im = new Image();
    im.src = 'data:image/svg+xml;base64,' + btoa(svg);
    await im.decode();
    const c = document.createElement('canvas');
    c.width = 800;
    c.height = 800;
    c.getContext('2d').drawImage(im, 0, 0);
    return c.toDataURL('image/png').split(',')[1];
  }, svg);
  await page.setInputFiles('[data-testid=import-image]', { name: 'house.png', mimeType: 'image/png', buffer: Buffer.from(b64, 'base64') });
  await page.waitForTimeout(800);
  await page.click('text=Trace image…');
  await page.waitForFunction(() => /Create [1-9]/.test(document.querySelector('.modal footer .btn.primary')?.textContent || ''), null, { timeout: 30000 });
  await page.click('.modal footer .btn.primary');
  await page.waitForTimeout(400);

  // The two biggest colour shapes get the Glitter finish.
  const info = await page.evaluate(() => {
    const { documentStore, drawAnim } = window.prodraw;
    let d = documentStore.getState().doc;
    const l = d.layerOrder.map((id) => d.layers[id]).find((l) => l.drawAnim && l.drawAnim.palette);
    const area = (o) => { const xs = o.geometry.anchors.map((a) => a.x), ys = o.geometry.anchors.map((a) => a.y); return (Math.max(...xs) - Math.min(...xs)) * (Math.max(...ys) - Math.min(...ys)); };
    const ids = [...l.objectIds].filter((id) => d.objects[id].fill.kind === 'solid').sort((a, b) => area(d.objects[b]) - area(d.objects[a])).slice(1, 3);
    documentStore.getState().apply('Glitter', (x) => {
      const objects = { ...x.objects };
      for (const id of ids) objects[id] = { ...objects[id], fill: { kind: 'texture', texture: 'glitter', color: objects[id].fill.color, scale: 1, strength: 1 } };
      return { ...x, objects };
    });
    d = documentStore.getState().doc;
    const items = drawAnim.drawSchedule(d, d.layers[l.id]).items.filter((i) => ids.includes(i.objectId));
    return { ids, done: items.map((i) => i.fillEnd).sort((a, b) => a - b) };
  });
  console.log('glitter shapes', info.ids.length, 'done at', info.done.map((t) => t.toFixed(1)));
  assert.equal(info.done.length, 2);

  const setT = async (t) => {
    await page.evaluate((t) => window.prodraw.animationStore.getState().setTime(t), t);
    await page.waitForTimeout(150);
  };
  const scene = () => page.evaluate(() => [...document.querySelectorAll('svg[data-draw-anim]')].map((s) => s.innerHTML).join(''));
  const frame = async (name, t) => {
    const png = await page.evaluate(async (t) => {
      const { documentStore, renderComposite } = window.prodraw;
      const c = await renderComposite(documentStore.getState().doc, { time: t, transparent: false, noCache: true });
      return c.toDataURL('image/png').split(',')[1];
    }, t);
    fs.writeFileSync(path.join(__dirname, `glitter-${name}.png`), Buffer.from(png, 'base64'));
  };

  const t0 = info.done[0];
  await setT(t0 - 0.05);
  let h = await scene();
  assert.ok(!h.includes('glitter-pop'), 'nothing before the shape is coloured');
  await setT(t0 + 0.3);
  h = await scene();
  assert.ok(h.includes('glitter-fx') && h.includes('glitter-pop') && h.includes('linearGradient'), 'sparkles, shine and star pop');
  await frame('pop', t0 + 0.3);
  await setT(t0 + 3);
  h = await scene();
  assert.ok(h.includes('glitter-fx') && !h.includes('glitter-pop'), 'keeps twinkling after the pop');
  const t1 = info.done[1] + 2.5;
  await setT(t1);
  await page.screenshot({ path: 'e2e/glitter-canvas.png' });
  await frame('twinkle', t1);

  // Turn it off in the Theme panel.
  await page.click('[data-testid=open-theme]');
  await page.uncheck('[data-testid=fun-glitter] input');
  await page.click('.modal footer .btn.primary');
  await setT(t0 + 0.3);
  assert.ok(!(await scene()).includes('glitter-fx'), 'off');

  assert.deepEqual(errors, []);
  console.log('glitter smoke: OK');
  await browser.close();
})().catch((e) => {
  console.error(e);
  process.exit(1);
});
