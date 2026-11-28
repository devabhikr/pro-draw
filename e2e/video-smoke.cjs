/** Video export smoke test: draw & colour animation → WebM file that a <video> element can load with the right size and length. */
const { chromium } = require('playwright');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const BASE = process.env.BASE_URL || 'http://localhost:4173';
(async () => {
  const browser = await chromium.launch();
  const page = await browser.newPage({ viewport: { width: 1440, height: 900 }, acceptDownloads: true });
  const errors = [];
  page.on('pageerror', (e) => errors.push(String(e)));
  page.on('console', (m) => m.type() === 'error' && errors.push(m.text()));
  await page.goto(BASE);
  await page.waitForSelector('.workspace'); await page.waitForTimeout(400);
  const codecs = await page.evaluate(async () => typeof VideoEncoder !== 'undefined' && (await VideoEncoder.isConfigSupported({ codec: 'vp8', width: 1280, height: 720 })).supported);
  console.log('webcodecs vp8', codecs);

  // Two shapes, then animate the layer.
  await page.keyboard.press('u'); await page.click('text=Ellipse');
  const ws = await page.locator('.workspace').boundingBox();
  const at = async (x, y) => { const s = await page.evaluate(([x, y]) => window.prodraw.viewStore.getState().toScreen({ x, y }), [x, y]); return [ws.x + s.x, ws.y + s.y]; };
  let [x, y] = await at(300, 300); await page.mouse.move(x, y); await page.mouse.down(); [x, y] = await at(800, 800); await page.mouse.move(x, y, { steps: 3 }); await page.mouse.up();
  await page.click('text=Rectangle');
  [x, y] = await at(1000, 300); await page.mouse.move(x, y); await page.mouse.down(); [x, y] = await at(1600, 800); await page.mouse.move(x, y, { steps: 3 }); await page.mouse.up();
  await page.keyboard.press('v'); await page.keyboard.press('Escape');
  await page.click('text=Animate drawing');
  // Video of the whole animation (timeline grown to fit) at 24 fps, 720p.
  await page.evaluate(() => window.prodraw.documentStore.getState().apply('t', (d) => ({ ...d, timeline: { ...d.timeline, fps: 24 } })));
  const duration = await page.evaluate(() => window.prodraw.documentStore.getState().doc.timeline.duration);
  console.log('duration', duration);

  await page.click('button:has-text("Export video")');
  await page.waitForSelector('[data-testid=export-video]');
  await page.selectOption('.modal select >> nth=0', '720');
  const t0 = Date.now();
  const [download] = await Promise.all([page.waitForEvent('download', { timeout: 120000 }), page.click('[data-testid=export-video]')]);
  const file = await download.path();
  const buf = fs.readFileSync(file);
  console.log('video', download.suggestedFilename(), buf.length, 'bytes in', Date.now() - t0, 'ms');
  assert.ok(/720p24\.webm$/.test(download.suggestedFilename()));
  assert.deepEqual([...buf.subarray(0, 4)], [0x1a, 0x45, 0xdf, 0xa3]);
  fs.copyFileSync(file, 'e2e/export.webm');

  const meta = await page.evaluate(async (b64) => {
    const bytes = Uint8Array.from(atob(b64), (c) => c.charCodeAt(0));
    const v = document.createElement('video');
    v.muted = true;
    v.src = URL.createObjectURL(new Blob([bytes], { type: 'video/webm' }));
    await new Promise((res, rej) => { v.onloadeddata = res; v.onerror = () => rej(new Error('video failed to load: ' + v.error?.message)); });
    // Seek near the end and grab a pixel to make sure frames decode.
    v.currentTime = v.duration - 0.1;
    await new Promise((res) => (v.onseeked = res));
    const c = document.createElement('canvas'); c.width = v.videoWidth; c.height = v.videoHeight;
    const x = c.getContext('2d'); x.drawImage(v, 0, 0);
    const mid = Array.from(x.getImageData(Math.round(c.width * 0.286), Math.round(c.height * 0.509), 1, 1).data);
    return { w: v.videoWidth, h: v.videoHeight, duration: v.duration, mid };
  }, buf.toString('base64'));
  console.log('meta', meta);
  assert.equal(meta.h, 720); assert.equal(meta.w, 1280);
  assert.ok(Math.abs(meta.duration - duration) < 0.15, 'duration matches the timeline');
  assert.ok(meta.mid[0] > 200 && meta.mid[1] > 160 && meta.mid[2] < 140, 'ellipse is coloured in at the end');
  const toasts = await page.evaluate(() => [...document.querySelectorAll('.toast')].map((t) => t.textContent));
  console.log('toasts', toasts); assert.ok(toasts.some((t) => /Exported video: 1280×720, 24 fps/.test(t)));
  console.log('errors', JSON.stringify(errors)); assert.deepEqual(errors, []);
  console.log('VIDEO OK');
  await browser.close();
})().catch((e) => { console.error(e); process.exit(1); });
