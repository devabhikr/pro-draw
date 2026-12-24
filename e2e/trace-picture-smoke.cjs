/**
 * Trace the picture: pick the "Trace the picture" style. Lines wait as grey dots,
 * the finished coloured picture shows in a corner from the start, and it can be
 * moved and resized in the Theme panel. The big outline gets numbered dots (dot to dot). Leaving the style turns it all off.
 * Uses PROJECT (a .prodraw.json, default: the test butterfly traced here).
 * Saves e2e/trace-picture-*.png. DEMO=1 also exports e2e/trace-picture.mp4.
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
  if (process.env.PROJECT) {
    await page.evaluate(() => window.prodraw.uiStore.getState().openDialog('open'));
    await page.setInputFiles('input[accept*=".prodraw"]', process.env.PROJECT);
    await page.waitForTimeout(1200);
  } else {
    const svg = fs.readFileSync(path.join(__dirname, 'fixtures/cartoon-butterfly.svg'), 'utf8');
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
    await page.setInputFiles('[data-testid=import-image]', { name: 'butterfly.png', mimeType: 'image/png', buffer: Buffer.from(b64, 'base64') });
    await page.waitForTimeout(800);
    await page.click('text=Trace image…');
    await page.waitForFunction(() => /Create [1-9]/.test(document.querySelector('.modal footer .btn.primary')?.textContent || ''), null, { timeout: 30000 });
    await page.click('.modal footer .btn.primary');
    await page.waitForTimeout(400);
  }
  const theme = () => page.evaluate(() => window.prodraw.documentStore.getState().doc.theme || {});

  await page.getByTestId('open-style').click();
  await page.getByTestId('style-trace').click();
  await page.keyboard.press('Escape');
  let th = await theme();
  assert.equal(th.dashed, true);
  assert.equal(th.dashKind, 'dot');
  assert.equal(th.guide, true);

  // At the start: grey dots and the guide picture.
  await page.evaluate(() => window.prodraw.animationStore.getState().setTime(0.05));
  await page.waitForTimeout(400);
  assert.ok((await page.locator('.workspace .guess-card').count()) >= 1, 'guide picture shows at the start');
  assert.ok((await page.locator('.workspace path[stroke="#9a9aa6"][stroke-dasharray^="0.01"]').count()) > 3, 'lines wait as dots');
  assert.equal(th.dotNumbers, true);
  assert.ok((await page.locator('.workspace .dot-numbers text').count()) >= 6, 'numbered dots');
  await page.screenshot({ path: 'e2e/trace-picture-start.png' });

  // Move and resize it in the Theme panel.
  await page.getByTestId('open-theme').click();
  await page.getByTestId('theme-guide').scrollIntoViewIfNeeded();
  await page.click('[data-testid=guide-spot] [data-value=bl]');
  await page.locator('[data-testid=guide-size]').fill('0.35');
  th = await theme();
  assert.deepEqual(th.guideAt, { x: 0.14, y: 0.8 });
  assert.equal(th.guideSize, 0.35);
  await page.screenshot({ path: 'e2e/trace-picture-panel.png' });
  await page.click('[data-testid=dash-kind] [data-value=dash]');
  assert.equal((await theme()).dashKind, 'dash');
  await page.click('[data-testid=dash-kind] [data-value=dot]');
  await page.keyboard.press('Escape');

  if (process.env.DEMO) {
    await page.evaluate(() => {
      const { documentStore, drawAnim } = window.prodraw;
      documentStore.getState().apply('demo', (d) => {
        const layers = { ...d.layers };
        for (const id of d.layerOrder) if (layers[id].drawAnim) layers[id] = { ...layers[id], drawAnim: { ...layers[id].drawAnim, drawSpeed: 900, maxDraw: 1.2, minDraw: 0.25, fillDuration: 0.9, fillSpeed: undefined, partPause: 0.15, pickDuration: 0.6, gap: 0.05, startAt: layers[id].drawAnim.startAfter ? 0.3 : 1 } };
        return { ...d, layers, theme: { ...d.theme, guideAt: { x: 0.86, y: 0.22 }, guideSize: 0.24 } };
      });
      const d = documentStore.getState().doc;
      let total = 0;
      for (const id of d.layerOrder) if (d.layers[id].drawAnim) total = Math.max(total, drawAnim.drawSchedule(d, d.layers[id]).total);
      documentStore.getState().apply('len', (x) => ({ ...x, timeline: { ...x.timeline, duration: total + 2 } }));
    });
    // The pen and the brush take turns: colouring starts only after the last line is drawn.
    const turns = await page.evaluate(() => {
      const { documentStore, drawAnim } = window.prodraw;
      const d = documentStore.getState().doc;
      const ls = d.layerOrder.map((id) => d.layers[id]).filter((l) => l.drawAnim);
      const pen = ls.filter((l) => l.drawAnim.pencil && !l.drawAnim.colourOnly);
      const brush = ls.filter((l) => l.drawAnim.colourOnly);
      const penEnd = Math.max(0, ...pen.flatMap((l) => drawAnim.drawSchedule(d, l).items.map((i) => i.drawEnd)));
      const brushStart = Math.min(Infinity, ...brush.flatMap((l) => drawAnim.drawSchedule(d, l).items.filter((i) => i.fillEnd > i.fillStart && !i.ink).map((i) => i.pickStart)));
      return { penEnd, brushStart };
    });
    console.log('pen ends', turns.penEnd.toFixed(2), 'brush starts', turns.brushStart.toFixed(2));
    assert.ok(turns.brushStart >= turns.penEnd - 0.01, 'brush waits for the pen');
    const mp4Ok = await page.evaluate(async () => typeof VideoEncoder !== 'undefined' && (await VideoEncoder.isConfigSupported({ codec: 'avc1.640028', width: 1280, height: 720, avc: { format: 'avc' } })).supported);
    const type = mp4Ok ? 'mp4' : 'webm';
    await page.click('button:has-text("Export video")');
    await page.waitForSelector('[data-testid=export-video]');
    await page.selectOption('label:has-text("Resolution") select', '720');
    await page.selectOption('label:has-text("File type") select', type);
    const [dl] = await Promise.all([page.waitForEvent('download', { timeout: 900000 }), page.click('[data-testid=export-video]')]);
    fs.copyFileSync(await dl.path(), `e2e/trace-picture.${type}`);
    console.log('demo', `e2e/trace-picture.${type}`);
    await page.keyboard.press('Escape');
  }

  // Leaving the style turns the dots and the guide off again.
  await page.getByTestId('open-style').click();
  await page.getByTestId('style-draw-fill').click();
  await page.keyboard.press('Escape');
  th = await theme();
  assert.equal(th.guide, false);
  assert.equal(th.dashed, false);
  assert.deepEqual(errors, []);
  console.log('trace picture smoke: OK');
  await browser.close();
})().catch((e) => {
  console.error(e);
  process.exit(1);
});
