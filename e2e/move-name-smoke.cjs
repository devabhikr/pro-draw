/**
 * Move the colour name (on a phone): turn Learn colours on, press "Move the name",
 * tap and drag the name on the picture, and check the video draws it there.
 * Saves e2e/move-name-*.png.
 */
const { chromium, devices } = require('playwright');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const BASE = process.env.BASE_URL || 'http://localhost:4173';
(async () => {
  const browser = await chromium.launch();
  const page = await browser.newPage({ ...devices['Pixel 7'] });
  const errors = [];
  page.on('pageerror', (e) => errors.push(String(e)));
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
  await page.evaluate(() => window.prodraw.uiStore.getState().openDialog('trace'));
  await page.waitForFunction(() => /Create [1-9]/.test(document.querySelector('.modal footer .btn.primary')?.textContent || ''), null, { timeout: 30000 });
  await page.click('.modal footer .btn.primary');
  await page.waitForTimeout(400);
  await page.evaluate(() => window.prodraw.uiStore.getState().openDialog('theme'));
  await page.check('[data-testid=game-learn] input');
  await page.locator('[data-testid=move-name]').scrollIntoViewIfNeeded();
  await page.screenshot({ path: 'e2e/move-name-panel.png' });
  await page.click('[data-testid=move-name]');
  await page.waitForSelector('[data-testid=name-mover]');
  await page.screenshot({ path: 'e2e/move-name-before.png' });

  // Tap low on the picture: the name jumps there.
  const ws = await page.locator('.workspace').boundingBox();
  const at = { x: ws.x + ws.width * 0.5, y: ws.y + ws.height * 0.72 };
  await page.touchscreen.tap(at.x, at.y);
  await page.waitForTimeout(200);
  let pos = await page.evaluate(() => window.prodraw.documentStore.getState().doc.theme.namePos);
  console.log('after tap', pos);
  assert.ok(pos, 'place saved');
  // Drag it to the left.
  await page.mouse.move(at.x, at.y);
  await page.mouse.down();
  await page.mouse.move(ws.x + ws.width * 0.3, ws.y + ws.height * 0.6, { steps: 6 });
  await page.mouse.up();
  await page.waitForTimeout(200);
  pos = await page.evaluate(() => window.prodraw.documentStore.getState().doc.theme.namePos);
  console.log('after drag', pos);
  await page.screenshot({ path: 'e2e/move-name-after.png' });
  await page.click('[data-testid=name-done]');
  assert.equal(await page.locator('[data-testid=name-mover]').count(), 0);

  // The video draws the name in the new place.
  const got = await page.evaluate(async () => {
    const { documentStore, drawAnim, renderComposite, animationStore } = window.prodraw;
    const d = documentStore.getState().doc;
    const l = d.layerOrder.map((id) => d.layers[id]).find((l) => l.drawAnim && l.drawAnim.palette);
    const it = drawAnim.drawSchedule(d, l).items.find((i) => i.hold);
    const holdAt = it.pickStart + (it.fillStart - it.pickStart - it.hold) * 0.6;
    animationStore.getState().setTime(holdAt + 0.8);
    await new Promise((r) => setTimeout(r, 200));
    const g = document.querySelector('svg[data-draw-tools] .learn-name');
    const c = await renderComposite(d, { time: holdAt + 0.8, transparent: false, noCache: true });
    return { t: g?.getAttribute('transform'), png: c.toDataURL('image/png').split(',')[1] };
  });
  fs.writeFileSync(path.join(__dirname, 'move-name-video.png'), Buffer.from(got.png, 'base64'));
  console.log('name in video', got.t);
  assert.ok(got.t && got.t.startsWith(`translate(${pos.x}.0 ${pos.y}.0)`), 'video uses the new place');
  assert.deepEqual(errors, []);
  await browser.close();
  console.log('move-name smoke OK');
})().catch((e) => {
  console.error(e);
  process.exit(1);
});
