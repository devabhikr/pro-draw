/**
 * Guess the picture: trace the test house, turn "Guess the picture" on with
 * the answer "house", then check the banner while drawing, the stop with
 * "Can you guess?" and count down, the answer, and the story lines.
 * Saves frames as e2e/picture-*.png.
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

  const setT = async (t) => {
    await page.evaluate((t) => window.prodraw.animationStore.getState().setTime(t), t);
    await page.waitForTimeout(150);
  };
  const scene = () => page.evaluate(() => [...document.querySelectorAll('svg[data-draw-anim], svg[data-draw-tools]')].map((s) => s.innerHTML).join(''));
  const frame = async (name, t) => {
    const png = await page.evaluate(async (t) => {
      const { documentStore, renderComposite } = window.prodraw;
      const c = await renderComposite(documentStore.getState().doc, { time: t, transparent: false, noCache: true });
      return c.toDataURL('image/png').split(',')[1];
    }, t);
    fs.writeFileSync(path.join(__dirname, `picture-${name}.png`), Buffer.from(png, 'base64'));
  };
  const items = () =>
    page.evaluate(() => {
      const { documentStore, drawAnim } = window.prodraw;
      const d = documentStore.getState().doc;
      const l = d.layerOrder.map((id) => d.layers[id]).find((l) => l.drawAnim && l.drawAnim.palette);
      return { dur: d.timeline.duration, items: drawAnim.drawSchedule(d, l).items.filter((i) => i.fillEnd > i.fillStart).sort((a, b) => a.pickStart - b.pickStart) };
    });

  const lines0 = await page.evaluate(() => {
    const { documentStore, drawAnim } = window.prodraw;
    const d = documentStore.getState().doc;
    const l = d.layerOrder.map((id) => d.layers[id]).find((l) => l.drawAnim && !l.drawAnim.colourOnly);
    return drawAnim.drawSchedule(d, l).items.map((i) => i.drawStart).sort((a, b) => a - b);
  });
  const before = await items();
  await page.click('[data-testid=open-theme]');
  await page.check('[data-testid=game-picture] input');
  await page.fill('[data-testid=picture-name]', 'house');
  await page.press('[data-testid=picture-name]', 'Enter');
  await page.screenshot({ path: 'e2e/picture-panel.png' });
  await page.click('.modal footer .btn.primary');
  const after = await items();
  const lines1 = await page.evaluate(() => {
    const { documentStore, drawAnim } = window.prodraw;
    const d = documentStore.getState().doc;
    const l = d.layerOrder.map((id) => d.layers[id]).find((l) => l.drawAnim && !l.drawAnim.colourOnly);
    return drawAnim.drawSchedule(d, l).items.map((i) => i.drawStart).sort((a, b) => a - b);
  });
  // Find where the drawing stops: the first line that moved.
  const k = lines1.findIndex((t, i) => t - lines0[i] > 1);
  const at = lines1[k - 1] + 0.01;
  console.log('lines', lines1.length, 'stops before line', k, 'video', before.dur, '->', after.dur);
  assert.ok(k > lines1.length * 0.4 && k < lines1.length * 0.8, 'stops part way');
  assert.ok(after.dur > before.dur);

  await setT(lines1[1]);
  assert.ok((await scene()).includes('What am I drawing?'), 'banner while drawing');
  // During the stop.
  const stopAt = await page.evaluate((k) => {
    const { documentStore, drawAnim } = window.prodraw;
    const d = documentStore.getState().doc;
    const l = d.layerOrder.map((id) => d.layers[id]).find((l) => l.drawAnim && !l.drawAnim.colourOnly);
    const it = drawAnim.drawSchedule(d, l).items.slice().sort((a, b) => a.drawStart - b.drawStart);
    return it[k - 1].drawEnd + (d.layers[l.id].drawAnim.gap || 0);
  }, k);
  await setT(stopAt + 1.2);
  let h = await scene();
  assert.ok(h.includes('Can you guess?'), 'asks');
  await frame('ask', stopAt + 1.2);
  await setT(stopAt + 3 + 0.8);
  h = await scene();
  assert.ok(h.includes('a house!'), 'answer');
  await frame('answer', stopAt + 3.8);

  // Story lines: asks first, says the answer after the stop.
  await page.click('[data-testid=open-story]');
  await page.click('[data-testid=story-fill]');
  await page.waitForTimeout(200);
  const lines = await page.$$eval('[data-testid=story-row][data-phase=draw] [data-testid=story-text]', (t) => t.map((x) => x.value).filter(Boolean));
  console.log('story', lines.slice(0, 5));
  assert.ok(/\?/.test(lines[0]) && !/house/.test(lines[0]), 'asks first');
  assert.ok(lines.some((l) => /a house/.test(l)), 'says the answer');
  await page.click('.modal footer .btn.primary');

  assert.deepEqual(errors, []);
  console.log('picture smoke: OK');
  await browser.close();
})().catch((e) => {
  console.error(e);
  process.exit(1);
});
