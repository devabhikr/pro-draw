/**
 * Saving a copy, on phone and PC sizes: the Save box says the work is only in this
 * browser and saves a file; the reminder shows on older uncopied work and goes away
 * after a copy; the file brings everything back after the browser is cleared; and
 * opening an old copy never replaces newer work. Saves e2e/save-copy-*.png.
 */
const { chromium, devices } = require('playwright');
const assert = require('node:assert/strict');
// LC_ALL below: without a UTF-8 locale Chromium drops Hindi file names.
const fs = require('node:fs');
const BASE = process.env.BASE_URL || 'http://localhost:4173';

async function run(browser, opts, tag) {
  const ctx = await browser.newContext({ ...opts, acceptDownloads: true });
  const page = await ctx.newPage();
  page.setDefaultTimeout(8000);
  const errors = [];
  page.on('pageerror', (e) => errors.push(String(e)));
  await page.goto(BASE);
  await page.waitForSelector('.workspace');
  const reminder = page.locator('[data-testid=copy-reminder]');
  const names = () => page.evaluate(() => new Promise((res) => {
    const r = indexedDB.open('prodraw');
    r.onsuccess = () => { const q = r.result.transaction('summaries').objectStore('summaries').getAll(); q.onsuccess = () => res(q.result.map((p) => p.name).sort()); };
  }));
  const rename = (name) => page.evaluate((name) => window.prodraw.documentStore.getState().apply('t', (d) => ({ ...d, name })), name);
  const state = () => page.evaluate(() => { const d = window.prodraw.documentStore.getState().doc; return { id: d.id, name: d.name, kinds: d.layerOrder.map((l) => d.layers[l].type), extra: 'rasterAssets' in d }; });
  const pixel = () => page.evaluate(async () => {
    const { documentStore, renderComposite } = window.prodraw;
    const d = documentStore.getState().doc;
    const c = await renderComposite(d, { scale: 1 });
    const cv = c.canvas ?? c;
    return [...cv.getContext('2d').getImageData(d.canvas.width / 2, d.canvas.height / 2, 1, 1).data];
  });
  const importFile = async (f) => {
    await page.evaluate(() => window.prodraw.uiStore.getState().openDialog('open'));
    await page.setInputFiles('.modal input[type=file]', f);
    await page.waitForSelector('.modal', { state: 'detached' });
  };

  // A picture layer, so the file must carry pixels too.
  const red = await page.evaluate(() => { const c = document.createElement('canvas'); c.width = c.height = 400; const x = c.getContext('2d'); x.fillStyle = '#ff0000'; x.fillRect(0, 0, 400, 400); return c.toDataURL().split(',')[1]; });
  await page.setInputFiles('[data-testid=import-image]', { name: 'red.png', mimeType: 'image/png', buffer: Buffer.from(red, 'base64') });
  await page.waitForFunction(() => window.prodraw.documentStore.getState().doc.layerOrder.length > 1);
  await rename('बिल्ली cat');
  assert.equal(await reminder.count(), 0, 'no reminder on a brand-new picture');
  // Pretend it was started an hour ago.
  await page.evaluate(() => { const st = window.prodraw.documentStore; st.setState({ doc: { ...st.getState().doc, createdAt: Date.now() - 3600e3 } }); });
  await reminder.waitFor();
  const r = await reminder.boundingBox(), c = await page.locator('.center').boundingBox();
  assert.ok(r.x >= c.x && r.x + r.width <= c.x + c.width + 1, 'reminder fits');
  const layers = page.locator('.sheet-toggle');
  if (await layers.count()) await layers.click({ trial: true });
  await page.screenshot({ path: `e2e/save-copy-${tag}-reminder.png` });

  // Save box.
  await page.click('[title^="Save project"]');
  await page.waitForSelector('[data-testid=save-ok]');
  assert.match(await page.textContent('.modal'), /only here/);
  await page.screenshot({ path: `e2e/save-copy-${tag}-box.png` });
  const [dl] = await Promise.all([page.waitForEvent('download'), page.click('[data-testid=save-copy]')]);
  assert.match(dl.suggestedFilename(), /^बिल्ली-cat-\d{4}-\d\d-\d\d\.prodraw\.json$/);
  const file = `/tmp/save-copy-${tag}.prodraw.json`;
  await dl.saveAs(file);
  assert.match(await page.textContent('[data-testid=last-copy]'), /Last copy/);
  await page.click('.modal footer .btn');
  assert.equal(await reminder.count(), 0, 'reminder gone after a copy');
  const first = await state();
  const px = await pixel();
  assert.ok(px[0] > 200 && px[1] < 80, `picture is red (${px})`);

  // Same file again: same project, no double.
  await importFile(file);
  assert.equal((await state()).id, first.id);
  assert.equal((await names()).length, 1);

  // Newer unsaved work in the browser stays when the old copy is opened.
  await rename('Newer');
  await importFile(file);
  assert.deepEqual(await names(), ['Newer', 'बिल्ली cat (from file)']);
  assert.notEqual((await state()).id, first.id);

  // A project that is not open can be copied from the list, pixels included.
  await page.evaluate(() => window.prodraw.uiStore.getState().openDialog('open'));
  await page.waitForSelector('.project-item');
  await page.screenshot({ path: `e2e/save-copy-${tag}-list.png` });
  const row = page.locator('.project-item', { hasText: 'Newer' });
  const [dl2] = await Promise.all([page.waitForEvent('download'), row.getByText('Save copy').click()]);
  const file2 = `/tmp/save-copy-${tag}-2.prodraw.json`;
  await dl2.saveAs(file2);
  assert.equal(Object.keys(JSON.parse(fs.readFileSync(file2, 'utf8')).rasterAssets).length, 1);

  // "Browser cleared": a clean browser gets the work back from the file.
  const ctx2 = await browser.newContext(opts);
  const p2 = await ctx2.newPage();
  await p2.goto(BASE);
  await p2.waitForSelector('.workspace');
  await p2.evaluate(() => window.prodraw.uiStore.getState().openDialog('open'));
  await p2.setInputFiles('.modal input[type=file]', file2);
  await p2.waitForSelector('.modal', { state: 'detached' });
  await p2.reload();
  await p2.waitForFunction(() => window.prodraw?.documentStore.getState().doc.name === 'Newer');
  // The name is there first; the picture's pixels load right after it.
  await p2.waitForFunction(() => { const c = document.querySelector('canvas.layer-canvas'); return !!c && c.getContext('2d').getImageData(c.width / 2, c.height / 2, 1, 1).data[3] > 0; });
  const px2 = await p2.evaluate(async () => { const { documentStore, renderComposite } = window.prodraw; const d = documentStore.getState().doc; const c = await renderComposite(d, { scale: 1 }); return [...(c.canvas ?? c).getContext('2d').getImageData(d.canvas.width / 2, d.canvas.height / 2, 1, 1).data]; });
  assert.deepEqual(px2, px, 'picture pixels came back');
  assert.equal(await p2.evaluate(() => 'rasterAssets' in window.prodraw.documentStore.getState().doc), false);

  assert.deepEqual(errors, []);
  await ctx.close();
  await ctx2.close();
}

(async () => {
  const browser = await chromium.launch({ env: { ...process.env, LC_ALL: 'C.UTF-8' } });
  await run(browser, devices['Pixel 7'], 'phone');
  await run(browser, { viewport: { width: 1280, height: 800 } }, 'pc');
  await browser.close();
  console.log('save-copy smoke OK');
})().catch((e) => { console.error(e); process.exit(1); });
