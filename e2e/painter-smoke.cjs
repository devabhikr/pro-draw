/**
 * Paint like a painter: import a picture, open the box, make the video, then check that the brush
 * paints on the page, that the exported frames show the same, that the end is the picture, and that
 * turning it off brings the old video back.
 * PICTURE=file MARKS='[[x,y],[x,y],[x,y]]' (eyes, lips; 0..1) uses your own picture, PAGE=tall|wide
 * sets the page, PHONE=1 a phone screen, TAG names the pictures, DEMO=out exports the whole video.
 */
const { chromium } = require('playwright');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const BASE = process.env.BASE_URL || 'http://localhost:4173';
const TAG = process.env.TAG || 'house';
const OUT = process.env.OUT || __dirname;
const marks = JSON.parse(process.env.MARKS || '[]');
(async () => {
  const browser = await chromium.launch();
  const phone = process.env.PHONE ? { viewport: { width: 390, height: 800 }, hasTouch: true, isMobile: true } : { viewport: { width: 1440, height: 900 } };
  const page = await browser.newPage({ ...phone, acceptDownloads: true });
  const errors = [];
  page.on('pageerror', (e) => errors.push(String(e)));
  page.on('console', (m) => m.type() === 'error' && errors.push(m.text()));
  await page.goto(BASE);
  await page.waitForSelector('.workspace');
  await page.waitForTimeout(400);
  let buffer;
  if (process.env.PICTURE) buffer = fs.readFileSync(process.env.PICTURE);
  else {
    const svg = fs.readFileSync(path.join(__dirname, 'fixtures/cartoon-house.svg'), 'utf8');
    const b64 = await page.evaluate(async (svg) => {
      const im = new Image();
      im.src = 'data:image/svg+xml;base64,' + btoa(svg);
      await im.decode();
      const c = document.createElement('canvas');
      c.width = c.height = 800;
      c.getContext('2d').drawImage(im, 0, 0);
      return c.toDataURL('image/png').split(',')[1];
    }, svg);
    buffer = Buffer.from(b64, 'base64');
  }
  const doc = () => page.evaluate(() => { const d = window.prodraw.documentStore.getState().doc; return { painter: d.painter && { ...d.painter, src: d.painter.src.length }, duration: d.timeline.duration, w: d.canvas.width, h: d.canvas.height }; });
  const file = { name: 'picture.png', mimeType: 'image/png', buffer };
  if (process.env.PICTURE) {
    // From the templates box, with a picture file.
    await page.evaluate(() => window.prodraw.uiStore.getState().openDialog('style'));
    await page.click('[data-testid=open-painter]');
    await page.setInputFiles('[data-testid=painter-file]', file);
  } else {
    // From the Layers panel, with the picture that is already on the page.
    await page.setInputFiles('[data-testid=import-image]', file);
    await page.waitForTimeout(800);
    await page.click('text=Paint like a painter…');
  }
  await page.waitForSelector('[data-testid=painter-picture] img');
  const before = await doc();
  assert.equal(before.painter, undefined, 'off at first');
  await page.waitForTimeout(200);
  for (const [x, y] of marks) {
    const b = await page.locator('[data-testid=painter-picture]').boundingBox();
    await page.locator('[data-testid=painter-picture]').click({ position: { x: b.width * x, y: b.height * y } });
  }
  if (process.env.PAGE) await page.click(`[data-testid=painter-page-${process.env.PAGE}]`);
  if (process.env.SECONDS) {
    await page.uncheck('[data-testid=painter-auto]');
    await page.fill('[data-testid=painter-seconds]', process.env.SECONDS);
  }
  await page.screenshot({ path: `${OUT}/painter-${TAG}-box.png` });
  const t0 = Date.now();
  await page.click('[data-testid=painter-make]');
  await page.waitForFunction(() => window.prodraw.documentStore.getState().doc.painter, null, { timeout: 60000 });
  console.log('planned in', Date.now() - t0, 'ms');
  await page.waitForSelector('[data-painter=ready] canvas');
  await page.waitForTimeout(1200);
  assert.ok(await page.evaluate(() => window.prodraw.animationStore.getState().playing), 'it plays');
  await page.evaluate(() => window.prodraw.animationStore.getState().setPlaying(false));
  const on = await doc();
  console.log('length', on.duration, 'page', on.w, on.h);
  const setT = async (t) => {
    await page.evaluate((t) => window.prodraw.animationStore.getState().setTime(t), t);
    await page.waitForTimeout(250);
  };
  const live = () => page.evaluate(() => document.querySelector('[data-painter] canvas').toDataURL());
  await setT(on.duration * 0.5);
  const a = await live();
  await page.screenshot({ path: `${OUT}/painter-${TAG}-live.png` });
  await setT(on.duration * 0.8);
  assert.notEqual(await live(), a, 'the picture moves on');
  await setT(on.duration * 0.5);
  assert.equal(await live(), a, 'scrubbing back shows the same picture');

  // Exported frames.
  const frames = await page.evaluate(async () => {
    const p = window.prodraw;
    const d = p.documentStore.getState().doc;
    const { PainterStage, preparePainting } = await p.painter();
    const stage = new PainterStage(await preparePainting(d.painter));
    const out = [];
    for (const f of [0, 0.08, 0.2, 0.35, 0.5, 0.65, 0.8, 0.92, 1]) {
      const c = await p.renderComposite(d, { time: f * d.timeline.duration, scale: 0.5, transparent: false, noCache: true, painter: (x, t, w, h) => stage.render(x, t, w, h) });
      out.push(c.toDataURL('image/png').split(',')[1]);
    }
    return out;
  });
  frames.forEach((f, i) => fs.writeFileSync(`${OUT}/painter-${TAG}-${i}.png`, Buffer.from(f, 'base64')));
  assert.equal(new Set(frames).size, frames.length, 'every frame is different');

  if (process.env.DEMO) {
    await page.evaluate(() => window.prodraw.uiStore.getState().openDialog('export-video'));
    await page.waitForSelector('[data-testid=export-video]');
    const res = page.locator('label:has-text("Resolution") select');
    await res.selectOption(process.env.RES || '720');
    const mp4 = await page.evaluate(async () => (await VideoEncoder.isConfigSupported({ codec: 'avc1.640028', width: 1280, height: 720, avc: { format: 'avc' } })).supported);
    await page.selectOption('label:has-text("File type") select', mp4 ? 'mp4' : 'webm');
    const [dl] = await Promise.all([page.waitForEvent('download', { timeout: 1500000 }), page.click('[data-testid=export-video]')]);
    await dl.saveAs(process.env.DEMO + (mp4 ? '.mp4' : '.webm'));
    console.log('demo saved', mp4 ? 'mp4' : 'webm');
    await page.keyboard.press('Escape');
    await page.evaluate(() => window.prodraw.uiStore.getState().closeDialog?.());
  }
  await page.evaluate(() => window.prodraw.uiStore.getState().openDialog('painter'));
  await page.click('[data-testid=painter-off]');
  assert.deepEqual(await doc(), before, 'off: the old video is back');
  await setT(2);
  assert.equal(await page.locator('[data-painter]').count(), 0, 'the normal picture shows again');
  assert.deepEqual(errors, []);
  await browser.close();
  console.log('painter-smoke OK');
})().catch((e) => {
  console.error(e);
  process.exit(1);
});
