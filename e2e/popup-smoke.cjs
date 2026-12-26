/**
 * 3D pop-up ending: open a picture, tick "3D pop-up" in Theme → Fun, then check that the video gets
 * longer, the finished picture leaves the flat page and comes back as a toy that moves, both in
 * the live view and in an exported video. Saves e2e/popup-*.png.
 * PROJECT=file.prodraw.json uses your own picture; DEMO=out.mp4 exports the whole video there
 * (SPEED=1 draws faster so the demo is short).
 */
const { chromium } = require('playwright');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const BASE = process.env.BASE_URL || 'http://localhost:4173';
const TAG = process.env.TAG || 'house';
(async () => {
  const browser = await chromium.launch({ args: ['--use-gl=angle', '--use-angle=swiftshader', '--enable-unsafe-swiftshader'] });
  const page = await browser.newPage({ viewport: { width: 1440, height: 900 }, acceptDownloads: true });
  const errors = [];
  page.on('pageerror', (e) => errors.push(String(e)));
  page.on('console', (m) => (m.type() === 'error' || /3D pop-up/.test(m.text())) && errors.push(m.text()));
  await page.goto(BASE);
  await page.waitForSelector('.workspace');
  await page.waitForTimeout(400);
  if (process.env.PROJECT) {
    await page.evaluate(() => window.prodraw.uiStore.getState().openDialog('open'));
    await page.setInputFiles('input[accept*=".prodraw"]', process.env.PROJECT);
    await page.waitForFunction(() => Object.keys(window.prodraw.documentStore.getState().doc.objects).length > 3);
    await page.waitForTimeout(500);
    if (await page.locator('.modal').count()) await page.keyboard.press('Escape');
  } else {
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
    await page.setInputFiles('[data-testid=import-image]', { name: 'house.png', mimeType: 'image/png', buffer: Buffer.from(b64, 'base64') });
    await page.waitForTimeout(800);
    await page.click('text=Trace image…');
    await page.waitForFunction(() => /Create [1-9]/.test(document.querySelector('.modal footer .btn.primary')?.textContent || ''), null, { timeout: 30000 });
    await page.click('.modal footer .btn.primary');
    await page.waitForTimeout(400);
  }
  const length = () => page.evaluate(() => window.prodraw.documentStore.getState().doc.timeline.duration);
  const before = await length();
  await page.click('[data-testid=open-theme]');
  await page.locator('[data-testid=fun-popup]').scrollIntoViewIfNeeded();
  assert.equal(await page.isChecked('[data-testid=fun-popup] input'), false, 'off at first');
  await page.check('[data-testid=fun-popup] input');
  await page.check('[data-testid=magic-finish] input');
  await page.screenshot({ path: 'e2e/popup-panel.png' });
  await page.click('.modal footer .btn.primary');
  if (process.env.SPEED)
    await page.evaluate(() => {
      window.prodraw.documentStore.getState().apply('fast', (d) => {
        const layers = { ...d.layers };
        for (const id of d.layerOrder) if (layers[id].drawAnim) layers[id] = { ...layers[id], drawAnim: { ...layers[id].drawAnim, drawSpeed: 2600, maxDraw: 0.7, minDraw: 0.1, fillDuration: 0.5, fillSpeed: undefined, partPause: 0, pickDuration: 0.4, gap: 0.03 } };
        return { ...d, layers };
      });
    });
  const start = await page.evaluate(() => window.prodraw.popupStart(window.prodraw.documentStore.getState().doc));
  console.log('length', before.toFixed(1), '→', (await length()).toFixed(1), 'pop-up at', start.toFixed(1));
  assert.ok(start > 0 && (await length()) >= start + 7.6 - 0.05, 'the video is long enough for the pop-up');

  const setT = (t) => page.evaluate((t) => window.prodraw.animationStore.getState().setTime(t), t);
  const flatShapes = () => page.evaluate(() => [...document.querySelectorAll('.workspace [data-draw-anim]')].reduce((n, s) => n + s.innerHTML.length, 0));
  await setT(start - 0.2);
  await page.waitForTimeout(300);
  const flat = await flatShapes();
  assert.equal(await page.locator('[data-popup=up]').count(), 0, 'not up before the picture is done');
  const t0 = Date.now();
  await setT(start + 2.6);
  await page.waitForSelector('[data-popup=up] canvas', { timeout: 60000 });
  console.log('toy ready after', Date.now() - t0, 'ms');
  assert.ok((await flatShapes()) < flat * 0.3, 'the flat picture is gone while the toy is up');
  await page.screenshot({ path: `e2e/popup-${TAG}-live.png` });
  const pixels = () => page.evaluate(() => document.querySelector('[data-popup] canvas').toDataURL().length);
  const a = await pixels();
  await setT(start + 4.4);
  await page.waitForTimeout(400);
  assert.notEqual(await pixels(), a, 'the toy moves');
  await setT(start - 0.2);
  await page.waitForTimeout(300);
  assert.equal(await page.locator('[data-popup=up]').count(), 0, 'flat again when scrubbed back');

  // The exported frames show it too.
  const frames = await page.evaluate(async (start) => {
    const p = window.prodraw;
    const doc = p.documentStore.getState().doc;
    const { PopupStage, preparePopup } = await p.popup3d();
    await preparePopup(doc);
    const stage = new PopupStage();
    const out = [];
    for (const e of [-0.1, 0.3, 0.75, 1.6, 2.6, 4.4, 5.65, 6.4]) {
      const c = await p.renderComposite(doc, { time: start + e, scale: 0.5, transparent: false, noCache: true, popup: (d, x, w, h) => stage.render(d, x, w, h) });
      out.push(c.toDataURL('image/png').split(',')[1]);
    }
    stage.dispose();
    return out;
  }, start);
  frames.forEach((f, i) => fs.writeFileSync(path.join(__dirname, `popup-${TAG}-${i}.png`), Buffer.from(f, 'base64')));
  assert.notEqual(frames[0], frames[4], 'exported frames show the toy');

  if (process.env.DEMO) {
    await page.evaluate((e) => window.prodraw.documentStore.getState().apply('len', (x) => ({ ...x, timeline: { ...x.timeline, duration: e } })), start + 9);
    await page.click('button:has-text("Export video")');
    await page.waitForSelector('[data-testid=export-video]');
    await page.selectOption('label:has-text("Resolution") select', '720');
    const mp4 = await page.evaluate(async () => (await VideoEncoder.isConfigSupported({ codec: 'avc1.640028', width: 1280, height: 720, avc: { format: 'avc' } })).supported);
    await page.selectOption('label:has-text("File type") select', mp4 ? 'mp4' : 'webm');
    const [dl] = await Promise.all([page.waitForEvent('download', { timeout: 1500000 }), page.click('[data-testid=export-video]')]);
    await dl.saveAs(process.env.DEMO + (mp4 ? '' : '.webm'));
    console.log('demo saved', mp4 ? 'mp4' : 'webm');
  }
  assert.deepEqual(errors, []);
  await browser.close();
  console.log('popup-smoke OK');
})().catch((e) => {
  console.error(e);
  process.exit(1);
});
