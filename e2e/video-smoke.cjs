/** Video export smoke test: draw & colour animation → MP4 (checked with ffprobe/ffmpeg when installed) and WebM (checked in a <video> element) with the right size and length. */
const { chromium } = require('playwright');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const { execFileSync } = require('node:child_process');
const BASE = process.env.BASE_URL || 'http://localhost:4173';
(async () => {
  const browser = await chromium.launch();
  const page = await browser.newPage({ viewport: { width: 1440, height: 900 }, acceptDownloads: true });
  // This test uses tools that are hidden until "All tools" is on.
  await page.addInitScript(() => localStorage.setItem('prodraw.prefs.v1', JSON.stringify({ ...JSON.parse(localStorage.getItem('prodraw.prefs.v1') || '{}'), allTools: true })));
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
  await page.selectOption('label:has-text("Resolution") select', '720');

  // MP4 (H.264) is the default file type when the browser can encode it.
  const mp4Ok = await page.evaluate(async () => typeof VideoEncoder !== 'undefined' && (await VideoEncoder.isConfigSupported({ codec: 'avc1.640028', width: 1280, height: 720, avc: { format: 'avc' } })).supported);
  if (mp4Ok) {
    assert.equal(await page.inputValue('label:has-text("File type") select'), 'mp4');
    const [dl] = await Promise.all([page.waitForEvent('download', { timeout: 120000 }), page.click('[data-testid=export-video]')]);
    const mp4 = fs.readFileSync(await dl.path());
    console.log('mp4', dl.suggestedFilename(), mp4.length, 'bytes');
    assert.ok(/720p24\.mp4$/.test(dl.suggestedFilename()));
    assert.equal(mp4.subarray(4, 8).toString(), 'ftyp');
    fs.copyFileSync(await dl.path(), 'e2e/export.mp4');
    let probe = null;
    try {
      probe = JSON.parse(execFileSync('ffprobe', ['-v', 'error', '-show_streams', '-show_format', '-count_frames', '-of', 'json', 'e2e/export.mp4']).toString());
    } catch (e) {
      if (e.code !== 'ENOENT') throw e;
      console.log('ffprobe not installed: skipping the MP4 decode check');
    }
    if (probe) {
      const st = probe.streams[0];
      console.log('ffprobe', st.codec_name, st.width, st.height, st.nb_read_frames, probe.format.duration);
      assert.equal(st.codec_name, 'h264');
      assert.equal(st.width, 1280);
      assert.equal(st.height, 720);
      assert.equal(Number(st.nb_read_frames), Math.round(duration * 24));
      assert.ok(Math.abs(Number(probe.format.duration) - duration) < 0.15, 'mp4 duration matches the timeline');
      // Last frame decodes with the ellipse coloured in.
      const px = execFileSync('ffmpeg', ['-v', 'error', '-sseof', '-0.2', '-i', 'e2e/export.mp4', '-frames:v', '1', '-vf', `crop=2:2:${2 * Math.round(640 * 0.286)}:${2 * Math.round(360 * 0.509)}`, '-f', 'rawvideo', '-pix_fmt', 'rgb24', '-']);
      console.log('mp4 pixel', [...px]);
      assert.ok(px[0] > 200 && px[1] > 160 && px[2] < 140, 'ellipse is coloured in at the end of the mp4');
    }
    await page.waitForTimeout(300);
    await page.click('button:has-text("Export video")');
    await page.waitForSelector('[data-testid=export-video]');
    await page.selectOption('label:has-text("Resolution") select', '720');
  } else console.log('H.264 encoding not available: skipping MP4');

  await page.selectOption('label:has-text("File type") select', 'webm');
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
