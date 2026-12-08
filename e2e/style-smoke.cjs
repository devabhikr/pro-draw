/**
 * Video styles (phone): pick a style in New, trace a picture, then switch styles on the same picture.
 * Colour only: the lines are there from the start. Colour names: colour names on. Teaching: story voice on.
 */
const { chromium, devices } = require('playwright');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const BASE = process.env.BASE_URL || 'http://localhost:4173';
const SHOTS = process.env.SHOTS;
(async () => {
  const browser = await chromium.launch();
  const ctx = await browser.newContext({ ...devices['Pixel 7'] });
  const page = await ctx.newPage();
  const errors = [];
  page.on('pageerror', (e) => errors.push(String(e)));
  await page.goto(BASE);
  await page.waitForSelector('.app.mobile .workspace');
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

  // New: pick "Colour only", then start with the picture.
  await page.getByTestId('new-button').click();
  await page.waitForSelector('.style-picker');
  if (SHOTS) await page.screenshot({ path: `${SHOTS}/phone-new-style.png` });
  await page.getByTestId('style-colour-only').click();
  assert.equal(await page.getByTestId('style-colour-only').getAttribute('aria-checked'), 'true');
  await page.setInputFiles('[data-testid=new-image-input]', { name: 'house.png', mimeType: 'image/png', buffer: Buffer.from(b64, 'base64') });
  await page.waitForTimeout(1000);
  const st = () => page.evaluate(() => window.prodraw.documentStore.getState().doc.style);
  assert.equal(await st(), 'colour-only');

  // Trace it.
  await page.evaluate(() => window.prodraw.documentStore.getState());
  if (!(await page.locator('.trace-controls').count())) {
    await page.locator('[title="Trace image into editable shapes"]').click();
  }
  await page.waitForSelector('.trace-controls .seg button.active:has-text("Cartoon")');
  await page.waitForFunction(() => /Create [1-9]/.test(document.querySelector('.modal footer .btn.primary')?.textContent || ''), null, { timeout: 30000 });
  await page.click('.modal footer .btn.primary');
  await page.waitForTimeout(500);

  const sched = () =>
    page.evaluate(() => {
      const p = window.prodraw;
      const d = p.documentStore.getState().doc;
      const anim = d.layerOrder.map((id) => d.layers[id]).filter((l) => l.drawAnim);
      return anim.map((l) => {
        const s = p.drawAnim.drawSchedule(d, l);
        return { name: l.name, colourOnly: !!l.drawAnim.colourOnly, maxDrawEnd: Math.max(0, ...s.items.map((i) => i.drawEnd)), firstFill: Math.min(...s.items.filter((i) => i.fillEnd > i.fillStart).map((i) => i.fillStart)), total: s.total };
      });
    });
  let s = await sched();
  console.log('colour only', JSON.stringify(s));
  const lines = s.find((l) => !l.colourOnly);
  const colours = s.find((l) => l.colourOnly);
  assert.ok(lines && colours, 'lines and colours layers');
  assert.equal(lines.maxDrawEnd, 0, 'colour only: lines are there from the start');
  assert.ok(colours.firstFill < 3, `colouring starts at once (${colours.firstFill})`);
  const colourOnlyTotal = colours.total;
  // Lines are visible in the first frame.
  await page.evaluate(() => window.prodraw.animationStore.getState().setTime(0.05));
  await page.waitForTimeout(300);
  if (SHOTS) await page.screenshot({ path: `${SHOTS}/phone-colour-only-start.png` });

  // Same picture, draw then colour: lines take time again.
  await page.getByTestId('open-style').click();
  await page.getByTestId('style-draw-fill').click();
  s = await sched();
  assert.ok(s.find((l) => !l.colourOnly).maxDrawEnd > 3, 'draw then colour: lines are drawn');
  assert.ok(s.find((l) => l.colourOnly).total > colourOnlyTotal + 3, 'longer video');

  // Colour names: learn colours on.
  await page.getByTestId('style-colour-names').click();
  assert.equal(await st(), 'colour-names');
  assert.equal(await page.evaluate(() => !!window.prodraw.documentStore.getState().doc.theme?.learn), true, 'colour names on');
  if (SHOTS) await page.screenshot({ path: `${SHOTS}/phone-style-dialog.png` });
  // The colour names are said: the clips load (offline files in the app) and the mix has sound there.
  const said = await page.evaluate(async () => {
    const d = window.prodraw.documentStore.getState().doc;
    const { buffer, failed } = await (await window.prodraw.audioMix())(d, d.timeline.duration);
    const ch = buffer.getChannelData(0);
    const voiceAt = [];
    // Find the first colour-name clip by checking the mix against a version with names switched off.
    const quiet = { ...d, theme: { ...d.theme, sayNames: false } };
    const q = (await (await window.prodraw.audioMix())(quiet, d.timeline.duration)).buffer.getChannelData(0);
    let diff = 0;
    for (let i = 0; i < ch.length; i++) diff += Math.abs(ch[i] - q[i]);
    return { failed, diff };
  });
  console.log('colour names', JSON.stringify(said));
  assert.deepEqual(said.failed, [], 'colour name clips load');
  assert.ok(said.diff > 100, 'colour names are heard in the mix');
  // Hindi names.
  await page.click('.modal footer .btn.primary');
  await page.getByTestId('open-theme').click();
  await page.getByTestId('name-lang-hi').click();
  assert.equal(await page.evaluate(() => window.prodraw.documentStore.getState().doc.theme.nameLang), 'hi');
  await page.evaluate(() => window.prodraw.animationStore.getState().setTime(0));
  await page.keyboard.press('Escape');
  await page.getByTestId('open-style').click();

  // Teaching: story voice on, and its lines are filled in.
  await page.getByTestId('style-teaching').click();
  const doc1 = await page.evaluate(() => window.prodraw.documentStore.getState().doc);
  assert.equal(doc1.story?.on, true, 'story on');
  assert.equal(!!doc1.theme?.learn, false, 'colour names off again');
  await page.click('.modal footer .btn.primary');
  await page.getByTestId('open-story').click();
  await page.waitForFunction(() => Object.keys(window.prodraw.documentStore.getState().doc.story.lines).length > 3);
  await page.keyboard.press('Escape');

  // Back to draw then colour: story off. Undo brings teaching back.
  await page.getByTestId('open-style').click();
  await page.getByTestId('style-draw-fill').click();
  await page.click('.modal footer .btn.primary');
  assert.equal(await page.evaluate(() => window.prodraw.documentStore.getState().doc.story.on), false);
  console.log('history', await page.evaluate(() => window.prodraw.documentStore.getState().past.slice(-5).map((p) => p.label)));
  await page.evaluate(() => window.prodraw.documentStore.getState().undo());
  assert.equal(await st(), 'teaching');

  assert.deepEqual(errors, []);
  await browser.close();
  console.log('style smoke: OK');
})().catch((e) => {
  console.error(e);
  process.exit(1);
});
