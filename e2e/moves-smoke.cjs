/**
 * Shape moves: trace the test house (or open PROJECT=file.prodraw.json), give every part "A mix of
 * moves" and one shape its own move, then check that the live view and the exported frame move and
 * settle back. Saves e2e/moves-*.png. DEMO=1 also exports e2e/moves-demo.mp4.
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
    const text = fs.readFileSync(process.env.PROJECT, 'utf8');
    await page.evaluate((text) => {
      const p = JSON.parse(text);
      window.prodraw.documentStore.getState().apply('open', () => p.document ?? p);
    }, text);
  } else {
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
  }
  await page.waitForTimeout(400);

  // All parts: from the Theme box.
  await page.click('[data-testid=open-theme]');
  const all = page.locator('.modal [data-testid=part-move] select');
  await all.scrollIntoViewIfNeeded();
  await all.selectOption('mix');
  await page.click('.modal footer .btn.primary');

  const moves = () =>
    page.evaluate(() => {
      const { documentStore, drawAnim } = window.prodraw;
      const d = documentStore.getState().doc;
      return d.layerOrder
        .filter((id) => d.layers[id].drawAnim)
        .flatMap((id) => drawAnim.drawSchedule(d, d.layers[id]).items.filter((i) => i.move).map((i) => ({ id: i.objectId, name: d.objects[i.objectId].name, move: i.move, end: i.fillEnd })))
        .sort((a, b) => a.end - b.end);
    });
  let list = await moves();
  console.log(list.map((m) => `${m.name}:${m.move}@${m.end.toFixed(1)}`).join(' '));
  assert.ok(new Set(list.map((m) => m.move)).size >= 3, 'a mix of moves');

  // One shape: its own move, from its panel.
  const one = list[1];
  await page.evaluate((id) => {
    const { documentStore, selectionStore } = window.prodraw;
    selectionStore.setState({ objectIds: [id], activeLayerId: documentStore.getState().doc.objects[id].layerId });
  }, one.id);
  const row = page.locator('[data-testid=shape-move] select');
  await row.scrollIntoViewIfNeeded();
  await row.selectOption('flip');
  await page.screenshot({ path: 'e2e/moves-panel.png' });
  list = await moves();
  assert.equal(list.find((m) => m.id === one.id).move, 'flip');
  await row.selectOption('none');
  assert.ok(!(await moves()).some((m) => m.id === one.id), 'stays still');
  await row.selectOption('');
  list = await moves();
  assert.ok(list.some((m) => m.id === one.id), 'back to the choice for all parts');
  await page.click('[data-testid=shape-move-play]');
  assert.ok(await page.evaluate(() => window.prodraw.animationStore.getState().playing), 'See it plays');
  await page.evaluate(() => window.prodraw.animationStore.setState({ playing: false }));

  // Live view and exported frame.
  const live = async (t) => {
    await page.evaluate((t) => window.prodraw.animationStore.getState().setTime(t), t);
    await page.waitForTimeout(120);
    return page.locator('[data-move]').count();
  };
  const frame = (name, t) =>
    page
      .evaluate(async (t) => {
        const { documentStore, renderComposite } = window.prodraw;
        return (await renderComposite(documentStore.getState().doc, { time: t, transparent: false, noCache: true })).toDataURL('image/png').split(',')[1];
      }, t)
      .then((b) => (fs.writeFileSync(path.join(__dirname, `moves-${name}.png`), Buffer.from(b, 'base64')), b));
  const m = list[0];
  assert.ok((await live(m.end + 0.35)) > 0, 'the shape moves in the live view');
  const mid = await frame('mid', m.end + 0.35);
  assert.equal(await live(m.end + 1.05), 0, 'at rest again');
  assert.notEqual(mid, await frame('rest', m.end + 1.05));
  if (process.env.FRAMES) for (const [i, x] of list.entries()) await frame(`f${String(i).padStart(2, '0')}-${x.move}`, x.end + 0.3);

  if (process.env.DEMO) {
    await page.click('button:has-text("Export video")');
    await page.waitForSelector('[data-testid=export-video]');
    await page.selectOption('label:has-text("Resolution") select', '720');
    const mp4 = await page.evaluate(async () => typeof VideoEncoder !== 'undefined' && (await VideoEncoder.isConfigSupported({ codec: 'avc1.640028', width: 1280, height: 720, avc: { format: 'avc' } })).supported);
    const type = mp4 ? 'mp4' : 'webm';
    await page.selectOption('label:has-text("File type") select', type);
    const [dl] = await Promise.all([page.waitForEvent('download', { timeout: 900000 }), page.click('[data-testid=export-video]')]);
    fs.copyFileSync(await dl.path(), `e2e/moves-demo.${type}`);
    console.log('demo', `e2e/moves-demo.${type}`);
  }
  assert.deepEqual(errors, []);
  console.log('moves smoke: OK');
  await browser.close();
})().catch((e) => {
  console.error(e);
  process.exit(1);
});
