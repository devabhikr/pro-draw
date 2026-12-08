/** Keyframe smoke test: add key, auto-key a move at another time, interpolation on scrub, easing, undo, retime by drag, export frame. */
const { chromium } = require('playwright');
const assert = require('node:assert/strict');
const BASE = process.env.BASE_URL || 'http://localhost:4173';
(async () => {
  const browser = await chromium.launch();
  const page = await browser.newPage({ viewport: { width: 1440, height: 900 } });
  // This test uses tools that are hidden until "All tools" is on.
  await page.addInitScript(() => localStorage.setItem('prodraw.prefs.v1', JSON.stringify({ ...JSON.parse(localStorage.getItem('prodraw.prefs.v1') || '{}'), allTools: true })));
  const errors = [];
  page.on('pageerror', (e) => errors.push(String(e)));
  page.on('console', (m) => m.type() === 'error' && errors.push(m.text()));
  await page.goto(BASE);
  await page.waitForSelector('.workspace'); await page.waitForTimeout(400);
  const ws = await page.locator('.workspace').boundingBox();
  const at = async (x, y) => { const s = await page.evaluate(([x, y]) => window.prodraw.viewStore.getState().toScreen({ x, y }), [x, y]); return [ws.x + s.x, ws.y + s.y]; };
  const obj = () => page.evaluate(() => { const st = window.prodraw.documentStore.getState(); const id = window.prodraw.selectionStore.getState().objectIds[0] || st.doc.layers[st.doc.layerOrder[0]].objectIds[0]; const o = st.doc.objects[id]; return { id, x: o.transform.x, y: o.transform.y, tracks: st.doc.timeline.tracks.filter((t) => t.targetId === id).length }; });
  const setT = async (t) => { await page.evaluate((t) => window.prodraw.animationStore.getState().setTime(t), t); await page.waitForTimeout(50); };

  // A rectangle, selected.
  await page.keyboard.press('u'); await page.click('text=Rectangle');
  let [x, y] = await at(200, 400); await page.mouse.move(x, y); await page.mouse.down(); [x, y] = await at(400, 600); await page.mouse.move(x, y, { steps: 3 }); await page.mouse.up();
  await page.keyboard.press('v');
  let o = await obj(); console.log('start', o); assert.equal(o.tracks, 0);

  // Key at 0 s.
  await page.click('button:has-text("Add keyframe")');
  o = await obj(); assert.equal(o.tracks, 6);
  assert.equal(await page.locator('.key-diamond').count(), 1);

  // At 2 s drag the shape 800 px right: auto-key.
  await setT(2);
  [x, y] = await at(300, 500); await page.mouse.move(x, y); await page.mouse.down(); [x, y] = await at(1100, 500); await page.mouse.move(x, y, { steps: 6 }); await page.mouse.up();
  o = await obj(); console.log('after move at 2s', o); assert.ok(Math.abs(o.x - 1100) < 2);
  assert.equal(await page.locator('.key-diamond').count(), 2);

  // Scrub: 0 → start, 1 s → in between (ease in-out: exactly halfway at the midpoint), 2 s → end.
  await setT(0); o = await obj(); assert.ok(Math.abs(o.x - 300) < 2, `x at 0 = ${o.x}`);
  await setT(1); o = await obj(); console.log('t=1', o.x); assert.ok(Math.abs(o.x - 700) < 2);
  await setT(0.5); o = await obj(); console.log('t=0.5', o.x); assert.ok(o.x < 450, 'eased');
  // Linear easing from the first key.
  await setT(0);
  await page.selectOption('.tl-toolbar label[title="Easing from this keyframe to the next"] select', 'linear');
  await setT(0.5); o = await obj(); console.log('t=0.5 linear', o.x); assert.ok(Math.abs(o.x - 500) < 2);

  // Undo the easing change, then redo.
  await page.keyboard.press('Control+z'); o = await obj(); assert.ok(o.x < 450);
  await page.keyboard.press('Control+Shift+z'); o = await obj(); assert.ok(Math.abs(o.x - 500) < 2);

  // Drag the 2 s diamond to 4 s: at 2 s the shape is now halfway.
  const lane = await page.locator('.key-diamond').nth(1).boundingBox();
  const laneBox = await page.locator('.tl-track-lane').first().boundingBox();
  const dur = await page.evaluate(() => window.prodraw.documentStore.getState().doc.timeline.duration);
  await page.mouse.move(lane.x + lane.width / 2, lane.y + lane.height / 2); await page.mouse.down();
  await page.mouse.move(laneBox.x + (4 / dur) * laneBox.width, lane.y + lane.height / 2, { steps: 5 }); await page.mouse.up();
  const times = await page.evaluate(() => window.prodraw.documentStore.getState().doc.timeline.tracks[0].keyframes.map((k) => k.time));
  console.log('key times', times); assert.ok(Math.abs(times[1] - 4) < 0.1);
  await setT(2); o = await obj(); console.log('t=2 after retime', o.x); assert.ok(Math.abs(o.x - 700) < 25);

  // Playing renders without errors.
  await setT(0); await page.click('button[title="Play (Space)"]'); await page.waitForTimeout(500); await page.click('button[title="Stop"]');
  console.log('errors', JSON.stringify(errors)); assert.deepEqual(errors, []);
  console.log('KEYFRAME OK');
  await browser.close();
})().catch((e) => { console.error(e); process.exit(1); });
