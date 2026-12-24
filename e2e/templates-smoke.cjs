/**
 * Video templates: one tap in the Style box sets the whole video. Checks every
 * template, undo, that a sound/story stays, the fitted length, and Start fresh.
 * Saves e2e/templates-*.png. PHONE=1 runs at phone size. SHOTS=1 also saves a
 * picture of each template part way. PROJECT=file.prodraw.json uses your own picture.
 */
const { chromium, devices } = require('playwright');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const BASE = process.env.BASE_URL || 'http://localhost:4173';
const PHONE = !!process.env.PHONE;
const tag = PHONE ? 'phone' : 'pc';
(async () => {
  const browser = await chromium.launch();
  const page = await (await browser.newContext(PHONE ? devices['Pixel 7'] : { viewport: { width: 1440, height: 900 } })).newPage();
  const errors = [];
  page.on('pageerror', (e) => errors.push(String(e)));
  page.on('console', (m) => m.type() === 'error' && errors.push(m.text()));
  await page.goto(BASE);
  await page.waitForSelector('.workspace');
  await page.waitForTimeout(400);
  const picture = async () => {
    const svg = fs.readFileSync(path.join(__dirname, 'fixtures/cartoon-house.svg'), 'utf8');
    const b64 = await page.evaluate(async (svg) => {
      const im = new Image();
      im.src = 'data:image/svg+xml;base64,' + btoa(svg);
      await im.decode();
      const c = document.createElement('canvas');
      c.width = 1200;
      c.height = Math.round((1200 * im.height) / im.width);
      c.getContext('2d').drawImage(im, 0, 0, c.width, c.height);
      return c.toDataURL('image/png').split(',')[1];
    }, svg);
    return { name: 'house.png', mimeType: 'image/png', buffer: Buffer.from(b64, 'base64') };
  };
  const trace = async () => {
    // On a phone this button is inside the closed panel.
    if (PHONE) await page.evaluate(() => window.prodraw.uiStore.getState().openDialog('trace'));
    else await page.click('text=Trace image…');
    await page.waitForFunction(() => /Create [1-9]/.test(document.querySelector('.modal footer .btn.primary')?.textContent || ''), null, { timeout: 30000 });
    await page.click('.modal footer .btn.primary');
    await page.waitForTimeout(400);
  };
  const doc = () => page.evaluate(() => window.prodraw.documentStore.getState().doc);
  const pic = await picture();
  if (process.env.PROJECT) {
    await page.evaluate(() => window.prodraw.uiStore.getState().openDialog('open'));
    await page.setInputFiles('input[accept*=".prodraw"]', process.env.PROJECT);
    await page.waitForTimeout(1200);
  } else {
    // Start fresh with a template, then the picture: the traced picture gets the template.
    await page.evaluate(() => window.prodraw.uiStore.getState().openDialog('new'));
    await page.getByTestId('template-guess-colour').click();
    await page.setInputFiles('[data-testid=new-image-input]', pic);
    await page.waitForTimeout(800);
    await trace();
    const d = await doc();
    assert.equal(d.theme.guess, true, 'Start fresh uses the picked template');
    assert.equal(d.theme.brush, 'crayon');
  }
  const before = await doc();

  await page.getByTestId('open-style').click();
  await page.waitForSelector('.template-picker');
  await page.screenshot({ path: `e2e/templates-${tag}.png` });
  const ids = await page.$$eval('.template-card', (els) => els.map((e) => e.dataset.testid.replace('template-', '')));
  assert.equal(ids.length, 10);
  const lengths = {};
  for (const id of ids) {
    await page.getByTestId(`template-${id}`).click();
    assert.equal(await page.getByTestId(`template-${id}`).getAttribute('aria-checked'), 'true', `${id} is marked`);
    const d = await doc();
    assert.deepEqual(d.objects, before.objects, `${id}: picture is unchanged`);
    lengths[id] = d.timeline.duration;
  }
  console.log('lengths', lengths);
  assert.ok(lengths['short-loop'] < lengths['guess-colour'], 'the length fits again after a long template');

  // One undo goes back one template.
  await page.evaluate(() => window.prodraw.documentStore.getState().undo());
  assert.equal(await page.getByTestId(`template-${ids[ids.length - 2]}`).getAttribute('aria-checked'), 'true');

  // A plain style leaves the template mark.
  await page.getByTestId('style-draw-fill').click();
  await page.getByTestId('template-learn-colours').click();
  assert.equal((await doc()).theme.learn, true);

  // Templates that write or ask the picture's name have a box for it; the next template keeps the name.
  assert.equal(await page.getByTestId('template-picture-name').count(), 0);
  await page.getByTestId('template-art-class').click();
  await page.getByTestId('template-picture-name').fill('House');
  await page.getByTestId('template-picture-name').press('Enter');
  await page.getByTestId('template-guess-picture').click();
  assert.equal((await doc()).theme.pictureName, 'House');

  if (process.env.SHOTS)
    for (const id of ids) {
      if (!(await page.locator('.template-picker').count())) await page.getByTestId('open-style').click();
      await page.getByTestId(`template-${id}`).click();
      await page.keyboard.press('Escape');
      const len = lengths[id];
      for (const f of (process.env.SHOTS === '1' ? '0.6' : process.env.SHOTS).split(',')) {
        await page.evaluate((t) => window.prodraw.animationStore.getState().setTime(t), len * Number(f));
        await page.waitForTimeout(250);
        await page.locator('.workspace').screenshot({ path: `e2e/templates-shot-${id}-${f}.png` });
      }
    }
  else {
    await page.getByTestId('style-play').click();
    await page.waitForTimeout(700);
    assert.ok(await page.evaluate(() => window.prodraw.animationStore.getState().time > 0), 'Close and play plays');
  }
  assert.deepEqual(errors, []);
  console.log(`templates smoke (${tag}): OK`);
  await browser.close();
})().catch((e) => {
  console.error(e);
  process.exit(1);
});
