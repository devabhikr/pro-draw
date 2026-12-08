/** Auto draw & colour smoke test: import → trace (animate on) → scrub frames → composite at a time → reorder → persistence. */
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

  // Picture: a house-like drawing (black roof outline triangle, blue wall, yellow sun).
  const b64 = await page.evaluate(() => {
    const c = document.createElement('canvas'); c.width = 600; c.height = 400; const x = c.getContext('2d');
    x.fillStyle = '#fff'; x.fillRect(0, 0, 600, 400);
    x.fillStyle = '#2f6fe0'; x.fillRect(120, 200, 220, 160);
    x.fillStyle = '#e03030'; x.beginPath(); x.moveTo(100, 200); x.lineTo(230, 80); x.lineTo(360, 200); x.closePath(); x.fill();
    x.fillStyle = '#ffc400'; x.beginPath(); x.arc(490, 90, 50, 0, Math.PI * 2); x.fill();
    return c.toDataURL('image/png').split(',')[1];
  });
  await page.setInputFiles('[data-testid=import-image]', { name: 'house.png', mimeType: 'image/png', buffer: Buffer.from(b64, 'base64') });
  await page.waitForTimeout(500);
  await page.click('text=Trace image…');
  // Filled shapes with synthetic outlines ("Colours" mode); cartoon-smoke.cjs covers Lines + Colours layers.
  await page.click('.trace-controls .seg button:has-text("Colours")');
  await page.waitForTimeout(300);
  await page.waitForFunction(() => /Create [1-9]/.test(document.querySelector('.modal footer .btn.primary')?.textContent || ''), null, { timeout: 10000 });
  await page.click('.modal footer .btn.primary');
  await page.waitForTimeout(300);

  const info = await page.evaluate(() => { const d = window.prodraw.documentStore.getState().doc; const l = d.layers[d.layerOrder[d.layerOrder.length - 1]]; return { n: l.objectIds.length, anim: !!l.drawAnim, duration: d.timeline.duration, order: l.drawAnim?.order.length }; });
  console.log('traced', info);
  assert.equal(info.n, 3); assert.ok(info.anim); assert.equal(info.order, 3);
  assert.ok((await page.locator('.draw-block.line').count()) === 3);
  assert.ok((await page.locator('.draw-block.fill').count()) === 3);


  const sched = await page.evaluate(() => {
    const d = window.prodraw.documentStore.getState().doc; const l = d.layers[d.layerOrder[d.layerOrder.length - 1]];
    return l.drawAnim;
  });
  const setT = async (t) => { await page.evaluate((t) => window.prodraw.animationStore.getState().setTime(t), t); await page.waitForTimeout(60); };
  const frame = () => page.evaluate(() => { const s = document.querySelector('svg[data-draw-anim]'); const tools = document.querySelector('svg[data-draw-tools]')?.innerHTML ?? ''; return s ? { html: s.innerHTML.length, dash: (s.innerHTML.match(/stroke-dasharray/g) || []).length, paint: (s.innerHTML.match(/<mask id="paint-/g) || []).length, clip: (s.innerHTML.match(/clip-path="url/g) || []).length, fills: (s.innerHTML.match(/fill="#(?!none)[0-9a-f]{6}"/g) || []).length, pencil: tools.includes('#ffb627'), brush: tools.includes('#8b5a2b'), palette: tools.includes('class="palette"') } : null; });
  await setT(0.01); let f = await frame(); console.log('t=0', f); assert.ok(f && f.fills === 0);
  await setT(sched.startAt + 0.2); f = await frame(); console.log('drawing first', f); assert.equal(f.dash, 1); assert.ok(f.pencil);
  await page.screenshot({ path: 'e2e/drawanim-lines.png' });
  // Find a time in the colouring phase from the schedule computed in page.
  const times = await page.evaluate(() => { const blocks = [...document.querySelectorAll('.draw-block.fill')].map((b) => b.getAttribute('title')); return blocks; });
  console.log('fill blocks', times);
  const firstFill = Math.min(...times.map((x) => parseFloat(/colour ([\d.]+)/.exec(x)[1])));
  await setT(firstFill - 0.3); f = await frame(); console.log('picking', f); assert.ok(f.palette && f.brush);
  await page.screenshot({ path: 'e2e/drawanim-pick.png' });
  await setT(firstFill + 0.3); f = await frame(); console.log('colouring', f); assert.equal(f.paint, 1, 'brush mask stroke'); assert.ok(f.brush && f.palette);
  await page.screenshot({ path: 'e2e/drawanim-colour.png' });
  const dur = await page.evaluate(() => window.prodraw.documentStore.getState().doc.timeline.duration);
  await setT(dur); f = await frame(); console.log('end', f); assert.equal(f.dash, 0); assert.ok(!f.palette && !f.brush && !f.pencil); assert.ok(f.fills >= 3);

  // Stop returns to the editable static view.
  await page.click('button[title="Stop"]'); await page.waitForTimeout(100);
  assert.equal(await page.locator('svg[data-draw-anim]').count(), 0);

  // Reorder: select a shape via its timeline block, then "Draw later".
  await page.locator('.draw-block.line').first().click();
  await page.waitForSelector('text=Drawing animation');
  const before = await page.evaluate(() => { const d = window.prodraw.documentStore.getState().doc; const l = d.layers[d.layerOrder[d.layerOrder.length - 1]]; return l.drawAnim.order.slice(); });
  const selId = await page.evaluate(() => window.prodraw.selectionStore.getState().objectIds[0]);
  await page.click('button[title="Draw later"]');
  const after = await page.evaluate(() => { const d = window.prodraw.documentStore.getState().doc; const l = d.layers[d.layerOrder[d.layerOrder.length - 1]]; return { order: l.drawAnim.order, preset: l.drawAnim.orderPreset }; });
  console.log('order', before.indexOf(selId), '->', after.order.indexOf(selId), after.preset);
  assert.equal(after.order.indexOf(selId), before.indexOf(selId) + 1); assert.equal(after.preset, 'custom');

  await page.keyboard.press('Control+s'); await page.waitForTimeout(2000);
  await page.reload(); await page.waitForSelector('.workspace'); await page.waitForTimeout(1200);
  const persisted = await page.evaluate(() => { const d = window.prodraw.documentStore.getState().doc; return Object.values(d.layers).some((l) => l.drawAnim && l.drawAnim.palette && l.drawAnim.orderPreset === 'custom'); });
  assert.ok(persisted);
  console.log('errors', JSON.stringify(errors)); assert.deepEqual(errors, []);
  console.log('DRAWANIM OK');
  await browser.close();
})().catch((e) => { console.error(e); process.exit(1); });
