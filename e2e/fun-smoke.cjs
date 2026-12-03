/**
 * Fun animations: trace the test house, turn on "colour pick" and "end" fun in the
 * Theme panel, then check the splash while a colour is picked and the end show
 * (confetti, stars, text, bounce). Saves frames as e2e/fun-*.png.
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

  const before = await page.evaluate(() => window.prodraw.documentStore.getState().doc.timeline.duration);
  await page.click('[data-testid=open-theme]');
  await page.click('[data-testid=theme-box] [data-value=crayons]');
  await page.check('[data-testid=fun-pick] input');
  await page.check('[data-testid=fun-finish] input');
  await page.fill('[data-testid=fun-text]', 'Great job!');
  await page.press('[data-testid=fun-text]', 'Enter');
  await page.screenshot({ path: 'e2e/fun-panel.png' });
  await page.click('.modal footer .btn.primary');
  const info = await page.evaluate(() => {
    const { documentStore, drawAnim } = window.prodraw;
    const d = documentStore.getState().doc;
    const l = d.layerOrder.map((id) => d.layers[id]).find((l) => l.drawAnim && l.drawAnim.palette);
    const items = drawAnim.drawSchedule(d, l).items.filter((i) => i.fillEnd > i.fillStart && i.fillStart > i.pickStart).sort((a, b) => a.pickStart - b.pickStart);
    const it = items[1];
    let total = 0;
    for (const id of d.layerOrder) if (d.layers[id].drawAnim) total = Math.max(total, drawAnim.drawSchedule(d, d.layers[id]).total);
    return { theme: d.theme, duration: d.timeline.duration, dip: it.pickStart + (it.fillStart - it.pickStart) * 0.52, total };
  });
  console.log('theme', info.theme, 'duration', before, '->', info.duration, 'picture done at', info.total.toFixed(1));
  assert.equal(info.theme.pickFx, true);
  assert.equal(info.theme.finishFx, true);
  assert.equal(info.theme.finishText, 'Great job!');
  assert.ok(info.duration >= info.total + 0.3 + 3.2, 'video is long enough for the end show');

  const setT = async (t) => {
    await page.evaluate((t) => window.prodraw.animationStore.getState().setTime(t), t);
    await page.waitForTimeout(120);
  };
  const overlay = () => page.evaluate(() => document.querySelector('[data-draw-tools]')?.innerHTML ?? '');
  const frame = async (name, t) => {
    const png = await page.evaluate(async (t) => {
      const { documentStore, renderComposite } = window.prodraw;
      const c = await renderComposite(documentStore.getState().doc, { time: t, transparent: false, noCache: true });
      return c.toDataURL('image/png').split(',')[1];
    }, t);
    fs.writeFileSync(path.join(__dirname, `fun-${name}.png`), Buffer.from(png, 'base64'));
  };

  // Colour pick: the crayon wiggles and paint splashes.
  await setT(info.dip + 0.15);
  let o = await overlay();
  assert.ok(o.includes('fun-splash'), 'splash when the colour is picked');
  assert.ok(/rotate\(-?\d+\.\d+ [\d.]+ 0\)/.test(o), 'picked crayon wiggles');
  await frame('pick', info.dip + 0.15);
  await setT(info.dip + 1.2);
  assert.ok(!(await overlay()).includes('fun-splash'), 'splash is over');

  // End show.
  const s = info.total + 0.3;
  await setT(s - 0.2);
  assert.ok(!(await overlay()).includes('fun-finish'));
  await setT(s + 0.25);
  const scale = await page.evaluate(() => document.querySelector('[data-draw-tools]')?.parentElement?.style.transform || '');
  assert.ok(/scale\(/.test(scale), 'picture bounces: ' + scale);
  await setT(s + 1.6);
  o = await overlay();
  assert.ok(o.includes('fun-finish') && o.includes('>G</tspan>'), 'confetti, stars and the text');
  await page.screenshot({ path: 'e2e/fun-canvas-end.png' });
  await frame('end', s + 1.6);

  // Turning it off removes it again.
  await page.click('[data-testid=open-theme]');
  await page.uncheck('[data-testid=fun-finish] input');
  await page.uncheck('[data-testid=fun-pick] input');
  await page.click('.modal footer .btn.primary');
  await setT(s + 1.6);
  assert.ok(!(await overlay()).includes('fun-finish'));

  assert.deepEqual(errors, []);
  console.log('fun smoke: OK');
  await browser.close();
})().catch((e) => {
  console.error(e);
  process.exit(1);
});
