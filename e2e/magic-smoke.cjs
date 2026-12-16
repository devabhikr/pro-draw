/**
 * Magic effects (pixelfx): trace the test house, turn on the three magic effects in
 * Theme → Fun, then check the sparkle burst when a colour is picked, the gold burst when a
 * part is coloured and the confetti poppers and fireworks at the end, both in the live view
 * and in the exported frame. Saves e2e/magic-*.png. DEMO=1 also exports e2e/magic-demo.mp4.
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

  await page.click('[data-testid=open-theme]');
  for (const id of ['magic-pick', 'magic-done', 'magic-finish']) {
    await page.locator(`[data-testid=${id}]`).scrollIntoViewIfNeeded();
    await page.check(`[data-testid=${id}] input`);
  }
  await page.locator('[data-testid=magic-pick]').screenshot({ path: 'e2e/magic-panel-row.png' }).catch(() => {});
  await page.screenshot({ path: 'e2e/magic-panel.png' });
  await page.click('.modal footer .btn.primary');

  if (process.env.DEMO) {
    // Quicker drawing and colouring so the demo is short.
    await page.evaluate(() => {
      const { documentStore } = window.prodraw;
      documentStore.getState().apply('fast', (d) => {
        const layers = { ...d.layers };
        for (const id of d.layerOrder) if (layers[id].drawAnim) layers[id] = { ...layers[id], drawAnim: { ...layers[id].drawAnim, drawSpeed: 1600, maxDraw: 0.7, minDraw: 0.2, fillDuration: 1.1, fillSpeed: undefined, partPause: 0.3, pickDuration: 1.1, gap: 0.05, startAt: 0.3 } };
        return { ...d, layers };
      });
    });
  }

  const info = await page.evaluate(() => {
    const { documentStore, drawAnim } = window.prodraw;
    const d = documentStore.getState().doc;
    const l = d.layerOrder.map((id) => d.layers[id]).find((l) => l.drawAnim && l.drawAnim.palette);
    const items = drawAnim.drawSchedule(d, l).items.filter((i) => i.fillEnd > i.fillStart && i.fillStart > i.pickStart).sort((a, b) => a.pickStart - b.pickStart);
    const it = items[1];
    let total = 0;
    for (const id of d.layerOrder) if (d.layers[id].drawAnim) total = Math.max(total, drawAnim.drawSchedule(d, d.layers[id]).total);
    return { theme: d.theme, duration: d.timeline.duration, dip: it.pickStart + (it.fillStart - it.pickStart) * 0.52, done: it.fillEnd, total };
  });
  console.log('duration', info.duration.toFixed(1), 'picture done at', info.total.toFixed(1));
  assert.equal(info.theme.magicPick, true);
  assert.equal(info.theme.magicDone, true);
  assert.equal(info.theme.magicFinish, true);
  assert.ok(info.duration >= info.total + 0.3 + 4.6, 'video is long enough for the fireworks');

  const setT = async (t) => {
    await page.evaluate((t) => window.prodraw.animationStore.getState().setTime(t), t);
    await page.waitForTimeout(150);
  };
  const overlay = () => page.evaluate(() => document.querySelector('[data-draw-tools]')?.innerHTML ?? '');
  const frame = async (name, t) => {
    const r = await page.evaluate(async (t) => {
      const { documentStore, renderComposite } = window.prodraw;
      const c = await renderComposite(documentStore.getState().doc, { time: t, transparent: false, noCache: true });
      // How many pixels are strongly coloured (sparkles, confetti) in the exported frame.
      const px = c.getContext('2d').getImageData(0, 0, c.width, c.height).data;
      let n = 0;
      for (let i = 0; i < px.length; i += 4) if (Math.max(px[i], px[i + 1], px[i + 2]) - Math.min(px[i], px[i + 1], px[i + 2]) > 60) n++;
      return { png: c.toDataURL('image/png').split(',')[1], n };
    }, t);
    fs.writeFileSync(path.join(__dirname, `magic-${name}.png`), Buffer.from(r.png, 'base64'));
    return r.n;
  };

  await setT(info.dip + 0.2);
  let o = await overlay();
  assert.ok(o.includes('magic-fx'), 'sparkle burst when the colour is picked');
  assert.ok(o.includes('blob:'), 'live view uses a short picture link');
  await frame('pick', info.dip + 0.2);

  await setT(info.done + 0.25);
  assert.ok((await overlay()).includes('magic-fx'), 'gold burst when a part is coloured');
  await frame('done', info.done + 0.25);

  const end = info.total + 0.3;
  await setT(end + 1.6);
  o = await overlay();
  assert.ok(o.includes('magic-finish'), 'fireworks at the end');
  const before = await frame('before-end', info.total + 0.1);
  const during = await frame('end', end + 1.6);
  console.log('coloured pixels before end', before, 'during fireworks', during);
  assert.ok(during > before + 2000, 'fireworks and confetti show in the exported frame');
  await setT(end + 6);
  assert.ok(!(await overlay()).includes('magic-'), 'gone after the show');

  if (process.env.DEMO) {
    await page.evaluate(() => {
      const { documentStore } = window.prodraw;
      documentStore.getState().apply('len', (x) => ({ ...x, timeline: { ...x.timeline, duration: Math.max(x.timeline.duration, 1) } }));
    });
    const mp4Ok = await page.evaluate(async () => typeof VideoEncoder !== 'undefined' && (await VideoEncoder.isConfigSupported({ codec: 'avc1.640028', width: 1280, height: 720, avc: { format: 'avc' } })).supported);
    const type = mp4Ok ? 'mp4' : 'webm';
    await page.click('button:has-text("Export video")');
    await page.waitForSelector('[data-testid=export-video]');
    await page.selectOption('label:has-text("Resolution") select', '720');
    await page.selectOption('label:has-text("File type") select', type);
    const [dl] = await Promise.all([page.waitForEvent('download', { timeout: 600000 }), page.click('[data-testid=export-video]')]);
    fs.copyFileSync(await dl.path(), `e2e/magic-demo.${type}`);
    console.log('demo', `e2e/magic-demo.${type}`);
  }

  assert.deepEqual(errors, []);
  console.log('magic smoke: OK');
  await browser.close();
})().catch((e) => {
  console.error(e);
  process.exit(1);
});
