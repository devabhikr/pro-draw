/**
 * Real brush (p5.brush): its own "Real brush" button next to Theme. Traces the
 * test house, checks the normal pen and brush are untouched while it is off,
 * switches it on (pencil lines + watercolour), checks the canvas and the
 * rendered frame show the painted pictures, tries each line and colour tool,
 * exports a short MP4, then switches it off again. Saves e2e/realbrush-*.png.
 *
 * Needs WebGL2: in a headless cloud box run Chromium with SwiftShader (done below).
 */
const { chromium } = require('playwright');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const BASE = process.env.BASE_URL || 'http://localhost:4173';
(async () => {
  const browser = await chromium.launch({ args: ['--use-gl=angle', '--use-angle=swiftshader', '--enable-unsafe-swiftshader'] });
  const page = await browser.newPage({ viewport: { width: 1440, height: 900 } });
  const errors = [];
  page.on('pageerror', (e) => errors.push(String(e)));
  page.on('console', (m) => (m.type() === 'error' || /WebGL contexts/.test(m.text())) && errors.push(m.text()));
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

  const total = await page.evaluate(() => window.prodraw.documentStore.getState().doc.timeline.duration);
  const setTime = (t) => page.evaluate((t) => window.prodraw.animationStore.getState().setTime(t), t);
  const canvasImages = () => page.evaluate(() => [...document.querySelectorAll('.layer-svg[data-layer] image')].map((i) => i.getAttribute('href').slice(0, 5)));
  const frame = async (name, t) => {
    const info = await page.evaluate(async (t) => {
      const c = await window.prodraw.renderComposite(window.prodraw.documentStore.getState().doc, { time: t, transparent: false, noCache: true });
      return { png: c.toDataURL('image/png').split(',')[1] };
    }, t);
    if (name) fs.writeFileSync(path.join(__dirname, `realbrush-${name}.png`), Buffer.from(info.png, 'base64'));
    return info.png;
  };

  // Off by default: the normal pen and brush, no painted pictures.
  await setTime(total * 0.6);
  await page.waitForTimeout(300);
  assert.equal((await page.evaluate(() => window.prodraw.documentStore.getState().doc.theme))?.realBrush, undefined);
  assert.equal((await canvasImages()).length, 0, 'no real brush pictures while it is off');
  const before = await frame('off', total);

  // Its own button, separate from Theme.
  assert.equal(await page.locator('[data-testid=open-realbrush]').count(), 1);
  assert.equal(await page.locator('[data-testid=open-theme]').count(), 1);
  await page.click('[data-testid=open-realbrush]');
  await page.waitForSelector('[data-testid=rb-on]');
  assert.equal(await page.locator('[data-testid=rb-lines]').count(), 0, 'choices show only when on');
  await page.click('[data-testid=rb-on] input');
  await page.waitForSelector('[data-testid=rb-lines]');
  let rb = await page.evaluate(() => window.prodraw.documentStore.getState().doc.theme.realBrush);
  assert.deepEqual(rb, { on: true, lines: 'pencil', colours: 'watercolour' });
  await page.waitForTimeout(300);
  await page.waitForFunction(() => !document.querySelector('[data-testid=rb-progress]'), null, { timeout: 120000 });
  await page.screenshot({ path: 'e2e/realbrush-panel.png' });
  await page.click('.modal footer .btn.primary');

  // The canvas shows the painted pictures (blob URLs) once the brush has painted them.
  await setTime(total * 0.6);
  await page.waitForTimeout(300);
  await setTime(total);
  await page.waitForTimeout(300);
  const imgs = await canvasImages();
  console.log('canvas pictures', imgs.length);
  assert.ok(imgs.length > 5 && imgs.every((h) => h === 'blob:'), 'painted pictures on the canvas');
  // Half way through a line: the picture shows under a mask that follows the line.
  const masked = await page.evaluate(() => {
    const { documentStore, drawAnim } = window.prodraw;
    const d = documentStore.getState().doc;
    const l = d.layerOrder.map((id) => d.layers[id]).find((l) => l.drawAnim && !l.drawAnim.colourOnly);
    const it = drawAnim.drawSchedule(d, l).items.find((i) => i.drawEnd > i.drawStart);
    return (it.drawStart + it.drawEnd) / 2;
  });
  await setTime(masked);
  await page.waitForTimeout(300);
  assert.ok((await page.locator('.layer-svg[data-layer] mask[id^=rbl-]').count()) >= 1, 'line picture revealed along the line');
  await frame('pencil-lines', masked);

  const after = await frame('pencil-watercolour', total);
  assert.notEqual(after, before, 'the video frame changes with the real brush');

  // Every line and colour tool paints.
  await page.click('[data-testid=open-realbrush]');
  for (const [lines, colours] of [
    ['charcoal', 'pencil'],
    ['marker', 'watercolour'],
    ['pen', 'off'],
    ['off', 'pencil'],
  ]) {
    await page.click(`[data-testid=rb-lines] [data-value=${lines}]`);
    await page.click(`[data-testid=rb-colours] [data-value=${colours}]`);
    await page.waitForTimeout(300);
    await page.waitForFunction(() => !document.querySelector('[data-testid=rb-progress]'), null, { timeout: 120000 });
    rb = await page.evaluate(() => window.prodraw.documentStore.getState().doc.theme.realBrush);
    assert.deepEqual(rb, { on: true, lines, colours });
    await frame(`${lines}-${colours}`, total);
  }
  await page.click(`[data-testid=rb-lines] [data-value=pencil]`);
  await page.click(`[data-testid=rb-colours] [data-value=watercolour]`);
  await page.waitForTimeout(300);
  await page.waitForFunction(() => !document.querySelector('[data-testid=rb-progress]'), null, { timeout: 120000 });
  await page.click('.modal footer .btn.primary');

  // A short MP4 with the real brush (same renderer as the frames above).
  await page.evaluate(() => window.prodraw.documentStore.getState().apply('t', (d) => ({ ...d, timeline: { ...d.timeline, fps: 24 } })));
  await page.click('button:has-text("Export video")');
  await page.waitForSelector('[data-testid=export-video]');
  await page.selectOption('label:has-text("Resolution") select', '720');
  const mp4Ok = await page.evaluate(async () => typeof VideoEncoder !== 'undefined' && (await VideoEncoder.isConfigSupported({ codec: 'avc1.640028', width: 1280, height: 720, avc: { format: 'avc' } })).supported);
  if (mp4Ok) {
    const [dl] = await Promise.all([page.waitForEvent('download', { timeout: 300000 }), page.click('[data-testid=export-video]')]);
    fs.copyFileSync(await dl.path(), 'e2e/realbrush.mp4');
    console.log('mp4', fs.statSync('e2e/realbrush.mp4').size, 'bytes');
  } else console.log('MP4 encoding not available here: skipped the video');
  await page.keyboard.press('Escape');

  // Off again: back to the normal pen and brush, exactly as before.
  await page.click('[data-testid=open-realbrush]');
  await page.click('[data-testid=rb-on] input');
  await page.click('.modal footer .btn.primary');
  await setTime(total);
  await page.waitForTimeout(300);
  assert.equal((await canvasImages()).length, 0, 'switched off: no pictures');
  assert.equal(await frame('', total), before, 'switched off: the frame is the same as before');

  assert.deepEqual(errors, []);
  console.log('realbrush smoke OK');
  await browser.close();
})().catch((e) => {
  console.error(e);
  process.exit(1);
});
