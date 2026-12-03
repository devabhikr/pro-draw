/**
 * Space key: tap = play / pause (resumes from the same spot); hold + drag = pan, no play.
 * Usage: npm run build && npx vite preview --port 4173 &  node e2e/space-play-smoke.cjs
 */
const { chromium } = require('playwright');
const assert = require('node:assert/strict');
const BASE = process.env.BASE_URL || 'http://localhost:4173';
(async () => {
  const browser = await chromium.launch();
  const page = await browser.newPage({ viewport: { width: 1440, height: 900 } });
  const errors = [];
  page.on('pageerror', (e) => errors.push(String(e)));
  await page.goto(BASE);
  await page.waitForSelector('.workspace'); await page.waitForTimeout(400);
  const anim = () => page.evaluate(() => { const a = window.prodraw.animationStore.getState(); return { playing: a.playing, time: a.time }; });

  await page.keyboard.press('Space');
  let a = await anim(); assert.equal(a.playing, true, 'Space starts play');
  await page.waitForTimeout(700);
  await page.keyboard.press('Space');
  a = await anim(); assert.equal(a.playing, false, 'Space pauses');
  assert.ok(a.time > 0.3, 'time moved: ' + a.time);
  const pausedAt = a.time;
  await page.waitForTimeout(300);
  assert.equal((await anim()).time, pausedAt, 'stays at same spot while paused');
  await page.keyboard.press('Space');
  await page.waitForTimeout(50);
  a = await anim(); assert.equal(a.playing, true); assert.ok(a.time >= pausedAt && a.time < pausedAt + 0.5, 'resumes from same spot: ' + a.time);
  await page.keyboard.press('Space');
  console.log('tap play/pause ok, paused at', pausedAt);

  // Hold Space + drag = pan, and must NOT toggle play.
  const before = await page.evaluate(() => ({ ...window.prodraw.viewStore.getState() }));
  const ws = await page.locator('.workspace').boundingBox();
  await page.keyboard.down('Space');
  await page.mouse.move(ws.x + 400, ws.y + 300); await page.mouse.down();
  await page.mouse.move(ws.x + 500, ws.y + 350, { steps: 5 }); await page.mouse.up();
  await page.keyboard.up('Space');
  const after = await page.evaluate(() => ({ ...window.prodraw.viewStore.getState() }));
  assert.ok(after.panX !== before.panX || after.panY !== before.panY, 'panned');
  assert.equal((await anim()).playing, false, 'pan does not play');
  console.log('space+drag pans, no play');

  // Typing in a text box: Space must not play.
  await page.evaluate(() => { const i = document.createElement('input'); i.id = 'tmp-in'; document.body.appendChild(i); i.focus(); });
  await page.keyboard.press('Space');
  assert.equal((await anim()).playing, false, 'typing space does not play');
  assert.equal(await page.inputValue('#tmp-in'), ' ');
  console.log('typing space ok');

  assert.deepEqual(errors, []);
  await browser.close();
  console.log('PASS');
})().catch((e) => { console.error(e); process.exit(1); });
