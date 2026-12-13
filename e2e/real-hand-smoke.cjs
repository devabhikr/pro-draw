/**
 * Real hand (made in code): trace the test house, switch on the real hand in the
 * Theme panel, pick pens, put a star picture on top of the pen, check the canvas
 * shows the hand with a pen in the colour being used, then export a video
 * (e2e/real-hand-demo.mp4 / .webm). DEMO=1 draws fast for a short demo.
 * BOX=markers shows a marker row the hand goes to for each colour.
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

  // A star picture with a see-through background, for the top of the pen.
  const star = await page.evaluate(() => {
    const c = document.createElement('canvas');
    c.width = 200;
    c.height = 200;
    const g = c.getContext('2d');
    g.beginPath();
    for (let i = 0; i < 10; i++) {
      const r = i % 2 ? 40 : 95;
      const a = -Math.PI / 2 + (i * Math.PI) / 5;
      g.lineTo(100 + r * Math.cos(a), 105 + r * Math.sin(a));
    }
    g.closePath();
    g.fillStyle = '#ffd60a';
    g.fill();
    g.lineWidth = 8;
    g.strokeStyle = '#e85d04';
    g.stroke();
    g.fillStyle = '#222';
    g.beginPath(); g.arc(82, 100, 7, 0, 7); g.arc(118, 100, 7, 0, 7); g.fill();
    g.beginPath(); g.lineWidth = 5; g.arc(100, 112, 16, 0.2, Math.PI - 0.2); g.stroke();
    return c.toDataURL('image/png').split(',')[1];
  });

  await page.click('[data-testid=open-theme]');
  if (process.env.BOX) {
    await page.click(`[data-testid=theme-box] [data-value=${process.env.BOX}]`);
    const box = page.locator('label.check:has-text("Show colour box") input');
    if (!(await box.isChecked())) await box.check();
  }
  await page.locator('[data-testid=real-hand-on] input').check();
  await page.click(`[data-testid=real-hand-line-pen] [data-value=${process.env.LINE_PEN || 'pencil'}]`);
  await page.click(`[data-testid=real-hand-colour-pen] [data-value=${process.env.COLOUR_PEN || 'felt'}]`);
  await page.setInputFiles('[data-testid=real-hand-topper]', { name: 'star.png', mimeType: 'image/png', buffer: Buffer.from(star, 'base64') });
  await page.waitForFunction(() => !!window.prodraw.documentStore.getState().doc.theme.realHand?.topper, null, { timeout: 10000 });
  const rh = await page.evaluate(() => { const h = window.prodraw.documentStore.getState().doc.theme.realHand; return { on: h.on, linePen: h.linePen, colourPen: h.colourPen, aspect: h.topperAspect }; });
  console.log('real hand', JSON.stringify(rh));
  assert.ok(rh.on && rh.aspect > 0.8 && rh.aspect < 1.25, 'real hand on with a star topper');
  await page.locator('[data-testid=real-hand]').scrollIntoViewIfNeeded();
  await page.screenshot({ path: 'e2e/real-hand-panel.png' });
  await page.click('.modal footer .btn.primary');

  // Draw a bit slower than normal so the hand is easy to see.
  await page.evaluate((demo) => {
    const { documentStore, drawAnim } = window.prodraw;
    documentStore.getState().apply('speed', (d) => {
      const layers = { ...d.layers };
      for (const id of d.layerOrder) if (layers[id].drawAnim) layers[id] = { ...layers[id], drawAnim: { ...layers[id].drawAnim, ...(demo ? { drawSpeed: 2200, maxDraw: 0.9, minDraw: 0.2, fillDuration: 0.7, fillSpeed: undefined, pickDuration: 0.9, gap: 0.05 } : {}), fillStyle: 'brush', pencil: true } };
      return { ...d, layers };
    });
    const d = documentStore.getState().doc;
    let total = 0;
    for (const id of d.layerOrder) if (d.layers[id].drawAnim) total = Math.max(total, drawAnim.drawSchedule(d, d.layers[id]).total);
    documentStore.getState().apply('len', (x) => ({ ...x, timeline: { ...x.timeline, duration: total + 2 } }));
  }, !!process.env.DEMO);
  const info = await page.evaluate(() => {
    const { documentStore, drawAnim } = window.prodraw;
    const d = documentStore.getState().doc;
    let firstFill = Infinity;
    let firstDraw = Infinity;
    for (const id of d.layerOrder) if (d.layers[id].drawAnim) for (const it of drawAnim.drawSchedule(d, d.layers[id]).items) {
      if (it.fillEnd > it.fillStart) firstFill = Math.min(firstFill, it.fillStart);
      if (it.drawEnd > it.drawStart) firstDraw = Math.min(firstDraw, it.drawStart);
    }
    return { duration: d.timeline.duration, firstFill, firstDraw };
  });
  console.log('duration', info.duration.toFixed(1), 'first line', info.firstDraw.toFixed(1), 'first colour', info.firstFill.toFixed(1));
  const at = async (t) => {
    await page.evaluate((t) => window.prodraw.animationStore.getState().setTime(t), t);
    await page.waitForTimeout(250);
    return page.evaluate(() => [...document.querySelectorAll('.workspace [data-real-hand]')].map((g) => g.getAttribute('data-real-hand')));
  };
  const drawing = await at(info.firstDraw + 0.2);
  assert.deepEqual(drawing, [process.env.LINE_PEN || 'pencil'], 'the hand holds the line pen while lines draw');
  await page.screenshot({ path: 'e2e/real-hand-lines.png' });
  const colouring = await at(info.firstFill + 0.5);
  assert.deepEqual(colouring, [process.env.COLOUR_PEN || 'felt'], 'the hand holds the colour pen while colouring');
  assert.ok(await page.evaluate(() => !!document.querySelector('.workspace [data-real-hand] image')), 'the star sits on the pen');
  await page.screenshot({ path: 'e2e/real-hand-canvas.png' });

  const mp4Ok = await page.evaluate(async () => typeof VideoEncoder !== 'undefined' && (await VideoEncoder.isConfigSupported({ codec: 'avc1.640028', width: 1280, height: 720, avc: { format: 'avc' } })).supported);
  const type = mp4Ok ? 'mp4' : 'webm';
  await page.click('button:has-text("Export video")');
  await page.waitForSelector('[data-testid=export-video]');
  await page.selectOption('label:has-text("Resolution") select', '720');
  await page.selectOption('label:has-text("File type") select', type);
  const [dl] = await Promise.all([page.waitForEvent('download', { timeout: 600000 }), page.click('[data-testid=export-video]')]);
  const out = `e2e/real-hand-demo.${type}`;
  fs.copyFileSync(await dl.path(), out);
  const streams = execFileSync('ffprobe', ['-v', 'error', '-show_entries', 'stream=codec_type', '-of', 'csv=p=0', out]).toString();
  assert.ok(/video/.test(streams), 'video made');
  console.log('errors', JSON.stringify(errors));
  assert.deepEqual(errors, []);
  console.log('REAL HAND OK', out);
  await browser.close();
})().catch((e) => {
  console.error(e);
  process.exit(1);
});
