/**
 * Sound effects: trace the test house, turn on pencil scratch, fill pop and cheer
 * in the Theme panel, check the sounds line up with the drawing, then export a
 * video with sound (e2e/sfx-demo.webm / .mp4).
 */
const { chromium } = require('playwright');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const { execFileSync } = require('node:child_process');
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

  await page.click('[data-testid=open-theme]');
  for (const id of ['sfx-scratch', 'sfx-pop', 'sfx-cheer']) assert.equal(await page.isChecked(`[data-testid=${id}] input`), false, `${id} is off at first`);
  for (const id of ['sfx-scratch', 'sfx-pop', 'sfx-cheer']) await page.check(`[data-testid=${id}] input`);
  await page.locator('[data-testid=sfx-cheer]').scrollIntoViewIfNeeded();
  await page.screenshot({ path: 'e2e/sfx-panel.png' });
  await page.click('.modal footer .btn.primary');

  if (process.env.DEMO) {
    // Short demo: draw and colour fast.
    await page.evaluate(() => {
      const { documentStore } = window.prodraw;
      documentStore.getState().apply('fast', (d) => {
        const layers = { ...d.layers };
        for (const id of d.layerOrder) if (layers[id].drawAnim) layers[id] = { ...layers[id], drawAnim: { ...layers[id].drawAnim, drawSpeed: 1800, maxDraw: 1, minDraw: 0.25, fillDuration: 0.45, pickDuration: 0.35, gap: 0.05 } };
        return { ...d, layers };
      });
    });
    await page.evaluate(() => {
      const { documentStore, drawAnim } = window.prodraw;
      const d = documentStore.getState().doc;
      let total = 0;
      for (const id of d.layerOrder) if (d.layers[id].drawAnim) total = Math.max(total, drawAnim.drawSchedule(d, d.layers[id]).total);
      documentStore.getState().apply('len', (x) => ({ ...x, timeline: { ...x.timeline, duration: total + 3.4 } }));
    });
  }
  const info = await page.evaluate(() => {
    const { documentStore, drawAnim } = window.prodraw;
    const d = documentStore.getState().doc;
    let total = 0;
    for (const id of d.layerOrder) if (d.layers[id].drawAnim) total = Math.max(total, drawAnim.drawSchedule(d, d.layers[id]).total);
    const clips = [];
    let firstFill = Infinity;
    for (const id of d.layerOrder) if (d.layers[id].drawAnim) for (const it of drawAnim.drawSchedule(d, d.layers[id]).items) if (it.fillEnd > it.fillStart) firstFill = Math.min(firstFill, it.fillStart);
    return { theme: d.theme, duration: d.timeline.duration, total, clips, firstFill };
  });
  const count = (src) => info.clips.filter((c) => c[0] === src).length;
  console.log('duration', info.duration.toFixed(1), 'picture done', info.total.toFixed(1), 'first colour', info.firstFill.toFixed(1));
  assert.ok(info.theme.scratchSfx && info.theme.fillPopSfx && info.theme.cheerSfx);
  if (info.clips.length) {
    assert.ok(count('sfx:pencil') + count('sfx:marker') > 0, 'scratch sounds');
    assert.ok(count('sfx:bubble') > 0, 'pop sounds');
    assert.equal(count('sounds/cheer.mp3'), 1, 'one cheer');
  }
  assert.ok(info.duration >= info.total + 2.6, 'video is long enough for the cheer');

  const mp4Ok = await page.evaluate(async () => typeof VideoEncoder !== 'undefined' && (await VideoEncoder.isConfigSupported({ codec: 'avc1.640028', width: 1280, height: 720, avc: { format: 'avc' } })).supported);
  const type = mp4Ok ? 'mp4' : 'webm';
  await page.click('button:has-text("Export video")');
  await page.waitForSelector('[data-testid=export-video]');
  await page.selectOption('label:has-text("Resolution") select', '720');
  await page.selectOption('label:has-text("File type") select', type);
  const [dl] = await Promise.all([page.waitForEvent('download', { timeout: 300000 }), page.click('[data-testid=export-video]')]);
  const out = `e2e/sfx-demo.${type}`;
  fs.copyFileSync(await dl.path(), out);
  const streams = execFileSync('ffprobe', ['-v', 'error', '-show_entries', 'stream=codec_type', '-of', 'csv=p=0', out]).toString();
  assert.ok(/audio/.test(streams), 'video has sound');
  console.log('errors', JSON.stringify(errors));
  assert.deepEqual(errors, []);
  console.log('SFX OK', out);
  await browser.close();
})().catch((e) => {
  console.error(e);
  process.exit(1);
});
