/**
 * Moving stickers (phone): add eyes and a mouth, drag the eyes, make them bigger,
 * and check they move in the video (blink, look around) and show up on time.
 * SHOTS=dir saves screenshots.
 */
const { chromium, devices } = require('playwright');
const assert = require('node:assert/strict');
const BASE = process.env.BASE_URL || 'http://localhost:4173';
const SHOTS = process.env.SHOTS || '';
(async () => {
  const browser = await chromium.launch();
  const ctx = await browser.newContext({ ...devices['Pixel 7'] });
  const page = await ctx.newPage();
  const errors = [];
  page.on('pageerror', (e) => errors.push(String(e)));
  await page.goto(BASE);
  await page.waitForSelector('.app.mobile .workspace');
  await page.waitForTimeout(400);
  const cdp = await ctx.newCDPSession(page);
  const toPage = async (p) => {
    const ws = await page.locator('.workspace').boundingBox();
    const s = await page.evaluate(([x, y]) => window.prodraw.viewStore.getState().toScreen({ x, y }), [p.x, p.y]);
    return { x: ws.x + s.x, y: ws.y + s.y };
  };
  const drag = async (a, b) => {
    const p = await toPage(a);
    const q = await toPage(b);
    const tp = (x, y) => [{ x, y, id: 1, radiusX: 4, radiusY: 4, force: 0.5 }];
    await cdp.send('Input.dispatchTouchEvent', { type: 'touchStart', touchPoints: tp(p.x, p.y) });
    for (let i = 1; i <= 10; i++) await cdp.send('Input.dispatchTouchEvent', { type: 'touchMove', touchPoints: tp(p.x + ((q.x - p.x) * i) / 10, p.y + ((q.y - p.y) * i) / 10) });
    await cdp.send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] });
    await page.waitForTimeout(200);
  };
  const stickers = () =>
    page.evaluate(() => {
      const d = window.prodraw.documentStore.getState().doc;
      return Object.values(d.objects)
        .filter((o) => o.sticker)
        .map((o) => ({ id: o.id, kind: o.sticker.kind, variant: o.sticker.variant, x: o.transform.x, y: o.transform.y, s: o.transform.scaleX, layer: d.layers[o.layerId].name }));
    });

  await page.getByTestId('open-stickers').click();
  await page.waitForSelector('.sticker-grid');
  await page.waitForTimeout(500);
  if (SHOTS) await page.screenshot({ path: `${SHOTS}/phone-stickers.png` });
  await page.getByTestId('sticker-eyes-round').click();
  let st = await stickers();
  assert.equal(st.length, 1);
  assert.equal(st[0].layer, 'Stickers');
  assert.deepEqual(await page.evaluate(() => window.prodraw.selectionStore.getState().objectIds), [st[0].id], 'new sticker is picked');
  assert.equal(await page.locator('.layer-svg [data-sticker="eyes"]').count(), 1, 'eyes drawn on the page');

  // Drag the eyes up and to the left.
  await drag({ x: st[0].x, y: st[0].y }, { x: st[0].x - 200, y: st[0].y - 150 });
  const moved = (await stickers())[0];
  assert.ok(Math.abs(moved.x - (st[0].x - 200)) < 15 && Math.abs(moved.y - (st[0].y - 150)) < 15, `eyes moved (${moved.x}, ${moved.y})`);
  // Bigger: pull the bottom-right corner out.
  const half = (100 * moved.s) / 2;
  await drag({ x: moved.x + half, y: moved.y + half }, { x: moved.x + half * 1.8, y: moved.y + half * 1.8 });
  const big = (await stickers())[0];
  assert.ok(big.s > moved.s * 1.3, `eyes bigger (${moved.s} → ${big.s})`);

  // A talking mouth under them.
  await page.getByTestId('open-stickers').click();
  await page.getByTestId('sticker-mouth-talk').click();
  st = await stickers();
  assert.equal(st.length, 2);

  // The same in the stickers box: tap one, change its size.
  await page.getByTestId('open-stickers').click();
  await page.getByTestId('sticker-editor').scrollIntoViewIfNeeded();
  await page.locator('[data-part=talk]').click({ force: true });
  await page.getByTestId('sticker-size').locator('input').focus();
  await page.keyboard.press('ArrowRight');
  await page.keyboard.press('ArrowRight');
  if (SHOTS) await page.screenshot({ path: `${SHOTS}/phone-sticker-size.png` });
  const grown = await stickers();
  assert.ok(grown[1].s > st[1].s && grown[0].s === st[0].s, 'only the tapped sticker is bigger');
  await page.click('.modal footer .btn');

  // In the video they move: two times give different pictures.
  const frames = await page.evaluate(async () => {
    const p = window.prodraw;
    const svgAt = async (t) => {
      p.animationStore.getState().setTime(t);
      await new Promise((r) => setTimeout(r, 80));
      return document.querySelector('.layer-svg [data-sticker="eyes"]')?.outerHTML ?? '';
    };
    return [await svgAt(0.5), await svgAt(1.4)];
  });
  assert.ok(frames[0] && frames[1] && frames[0] !== frames[1], 'eyes move while playing');
  await page.evaluate(() => window.prodraw.animationStore.getState().setTime(1.2));
  await page.waitForTimeout(150);
  if (SHOTS) await page.screenshot({ path: `${SHOTS}/phone-stickers-on-page.png` });
  assert.ok((await page.evaluate(() => window.prodraw.documentStore.getState().doc.timeline.duration)) >= 4, 'video long enough to see them');

  assert.deepEqual(errors, []);
  await browser.close();
  console.log('stickers smoke: OK');
})().catch((e) => {
  console.error(e);
  process.exit(1);
});
