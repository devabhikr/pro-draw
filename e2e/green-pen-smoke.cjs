/**
 * Green pen hands: trace the test house, pick a pencil hand for the lines and a
 * hand whose brush bristles are pure green for colouring (white backgrounds),
 * check the green part takes the colour being used, then export a video
 * (e2e/green-pen-demo.mp4 / .webm). DEMO=1 draws fast for a short demo.
 * COLOUR_HAND=a.png,b.png tries your own colour hand pictures.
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

  await page.click('[data-testid=open-theme]');
  if (process.env.BOX) {
    await page.click(`[data-testid=theme-box] [data-value=${process.env.BOX}]`);
    const box = page.locator('label.check:has-text("Show colour box") input');
    if (!(await box.isChecked())) await box.check();
  }
  const fx = (n) => path.join(__dirname, 'fixtures', n);
  // A pencil hand for the lines and a brush hand whose bristles are pure green (both on a white background).
  await page.setInputFiles('[data-testid=own-hand-input]', [fx('line-hand-1.png'), fx('line-hand-2.png')]);
  await page.waitForSelector('[data-testid=own-hand-frame-1]', { timeout: 20000 });
  await page.setInputFiles('[data-testid=colour-hand-input]', process.env.COLOUR_HAND ? process.env.COLOUR_HAND.split(',') : [fx('green-brush-hand-1.png'), fx('green-brush-hand-2.png')]);
  await page.waitForSelector('[data-testid=colour-hand-green]', { timeout: 20000 });
  const hands = await page.evaluate(() => {
    const t = window.prodraw.documentStore.getState().doc.theme;
    const corner = (src) => new Promise((ok) => { const im = new Image(); im.onload = () => { const c = document.createElement('canvas'); c.width = im.width; c.height = im.height; const g = c.getContext('2d'); g.drawImage(im, 0, 0); ok(g.getImageData(2, 2, 1, 1).data[3]); }; im.src = src; });
    return Promise.all([corner(t.ownHand.frames[0]), corner(t.ownColourHand.frames[0])]).then(([a, b]) => ({ lineGreen: !!t.ownHand.pens, colourGreen: t.ownColourHand.pens?.length, cornerAlpha: [a, b] }));
  });
  console.log('hands', JSON.stringify(hands));
  assert.equal(hands.lineGreen, false, 'the pencil hand has no green');
  assert.equal(hands.colourGreen, 2, 'the brush hand has a green part in both pictures');
  assert.deepEqual(hands.cornerAlpha, [0, 0], 'white background taken away');
  await page.locator('[data-testid=colour-hand]').scrollIntoViewIfNeeded();
  await page.screenshot({ path: 'e2e/green-pen-panel.png' });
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
    return page.evaluate(() => [...document.querySelectorAll('.workspace [data-own-hand]')].map((g) => g.getAttribute('data-own-hand')));
  };
  assert.match((await at(info.firstDraw + 0.2)).join(), /^line-/, 'the pencil hand draws the lines');
  await page.screenshot({ path: 'e2e/green-pen-lines.png' });
  assert.match((await at(info.firstFill + 0.5)).join(), /^colour-/, 'the brush hand colours');
  const tint = await page.evaluate(() => document.querySelector('.workspace [data-own-pen]')?.getAttribute('data-own-pen'));
  console.log('pen colour', tint);
  assert.ok(tint && tint !== '00ff00', 'the green bristles take the colour being used');
  await page.screenshot({ path: 'e2e/green-pen-canvas.png' });

  const mp4Ok = await page.evaluate(async () => typeof VideoEncoder !== 'undefined' && (await VideoEncoder.isConfigSupported({ codec: 'avc1.640028', width: 1280, height: 720, avc: { format: 'avc' } })).supported);
  const type = mp4Ok ? 'mp4' : 'webm';
  await page.click('button:has-text("Export video")');
  await page.waitForSelector('[data-testid=export-video]');
  await page.selectOption('label:has-text("Resolution") select', '720');
  await page.selectOption('label:has-text("File type") select', type);
  const [dl] = await Promise.all([page.waitForEvent('download', { timeout: 600000 }), page.click('[data-testid=export-video]')]);
  const out = `e2e/green-pen-demo.${type}`;
  fs.copyFileSync(await dl.path(), out);
  const streams = execFileSync('ffprobe', ['-v', 'error', '-show_entries', 'stream=codec_type', '-of', 'csv=p=0', out]).toString();
  assert.ok(/video/.test(streams), 'video made');
  console.log('errors', JSON.stringify(errors));
  assert.deepEqual(errors, []);
  console.log('GREEN PEN OK', out);
  await browser.close();
})().catch((e) => {
  console.error(e);
  process.exit(1);
});
