/**
 * Browser smoke test of the editor: pen → close → node edit → gradient → rotate →
 * duplicate → layers → shapes → simplify → PNG export → playback.
 * Usage: npm run build && npx vite preview --port 4173 &  node e2e/editor-smoke.cjs
 */
const { chromium } = require('playwright');
const assert = require('node:assert/strict');
const BASE = process.env.BASE_URL || 'http://localhost:4173';
(async () => {
  const browser = await chromium.launch();
  const ctx = await browser.newContext({ viewport: { width: 1440, height: 900 }, acceptDownloads: true });
  const page = await ctx.newPage();
  const errors = [];
  page.on('pageerror', (e) => errors.push(String(e)));
  page.on('console', (m) => m.type() === 'error' && errors.push(m.text()));
  await page.goto(BASE);
  await page.waitForSelector('.workspace'); await page.waitForTimeout(400);
  const ws = await page.locator('.workspace').boundingBox();
  const st = () => page.evaluate(() => { const d = window.prodraw.documentStore.getState(); return { objs: Object.values(d.doc.objects), layers: d.doc.layerOrder.length, past: d.past.map(p => p.label) }; });
  const at = async (x, y) => { const s = await page.evaluate(([x, y]) => window.prodraw.viewStore.getState().toScreen({ x, y }), [x, y]); return [ws.x + s.x, ws.y + s.y]; };
  await page.keyboard.press('p');
  { let [x, y] = await at(600, 300); await page.mouse.click(x, y);
  [x, y] = await at(1000, 300); await page.mouse.move(x, y); await page.mouse.down(); let [x2, y2] = await at(1100, 450); await page.mouse.move(x2, y2, { steps: 5 }); await page.mouse.up();
  [x, y] = await at(800, 750); await page.mouse.click(x, y);
  [x, y] = await at(500, 550); await page.mouse.move(x, y); await page.mouse.down(); [x2, y2] = await at(480, 400); await page.mouse.move(x2, y2, { steps: 5 }); await page.mouse.up();
  [x, y] = await at(600, 300); await page.mouse.move(x, y); await page.mouse.click(x, y); }
  let s = await st(); console.log('seeded objs', s.objs.length); assert.equal(s.objs.length, 1); assert.equal(s.objs[0].geometry.closed, true);
  const shape1 = s.objs.find(o => o.name === 'Shape 1');
  // select shape1, node tool, dblclick on curve point (657,706) world
  await page.keyboard.press('v');
  let [x, y] = await at(800, 450); await page.mouse.click(x, y);
  await page.keyboard.press('a');
  // compute an actual point on the segment via engine: sample world position of mid of segment 2
  const pt = await page.evaluate((id) => { const o = window.prodraw.documentStore.getState().doc.objects[id]; const as = o.geometry.anchors; const a = as[2], b = as[3]; const p0 = a, p1 = { x: a.x + (a.hout?.x || 0), y: a.y + (a.hout?.y || 0) }, p2 = { x: b.x + (b.hin?.x || 0), y: b.y + (b.hin?.y || 0) }, p3 = b; const t = .5, m = 1 - t; const lx = m*m*m*p0.x + 3*m*m*t*p1.x + 3*m*t*t*p2.x + t*t*t*p3.x; const ly = m*m*m*p0.y + 3*m*m*t*p1.y + 3*m*t*t*p2.y + t*t*t*p3.y; return { x: lx + o.transform.x, y: ly + o.transform.y }; }, shape1.id);
  [x, y] = await at(pt.x, pt.y); await page.mouse.dblclick(x, y);
  s = await st(); console.log('insert -> nodes', s.objs.find(o => o.id === shape1.id).geometry.anchors.length, s.past.slice(-1)); assert.equal(s.objs.find(o => o.id === shape1.id).geometry.anchors.length, 5);
  // bend segment: drag curve point
  await page.mouse.move(x, y); await page.mouse.down(); await page.mouse.move(x + 40, y + 40, { steps: 5 }); await page.mouse.up();
  s = await st(); console.log('bend', s.past.slice(-1));
  // delete selected node (the inserted one is selected)
  await page.keyboard.press('Delete');
  s = await st(); console.log('delete node -> nodes', s.objs.find(o => o.id === shape1.id).geometry.anchors.length, s.past.slice(-1));
  // gradient on shape1
  await page.keyboard.press('g');
  [x, y] = await at(550, 450); await page.mouse.move(x, y); await page.mouse.down(); [x, y] = await at(900, 450); await page.mouse.move(x, y, { steps: 5 }); await page.mouse.up();
  s = await st(); console.log('gradient', s.objs.find(o => o.id === shape1.id).fill.kind); assert.equal(s.objs.find(o => o.id === shape1.id).fill.kind, 'linear');
  // rotate with handle via select tool
  await page.keyboard.press('v');
  const rot = await page.locator('.rotate-handle').boundingBox();
  await page.mouse.move(rot.x + 5, rot.y + 5); await page.mouse.down(); await page.mouse.move(rot.x + 120, rot.y + 60, { steps: 8 }); await page.mouse.up();
  s = await st(); console.log('rotated', Math.round(s.objs.find(o => o.id === shape1.id).transform.rotation), s.past.slice(-1));
  // alt-drag duplicate
  [x, y] = await at(760, 480); await page.keyboard.down('Alt'); await page.mouse.move(x, y); await page.mouse.down(); await page.mouse.move(x + 100, y, { steps: 5 }); await page.mouse.up(); await page.keyboard.up('Alt');
  s = await st(); console.log('alt dup objs', s.objs.length, s.past.slice(-1));
  // add layer + draw rect onto it
  await page.click('button[title="Add vector layer"]');
  await page.keyboard.press('u'); await page.click('text=Star');
  [x, y] = await at(200, 700); await page.mouse.move(x, y); await page.mouse.down(); [x, y] = await at(450, 950); await page.mouse.move(x, y, { steps: 5 }); await page.mouse.up();
  s = await st(); console.log('layers', s.layers, 'objs', s.objs.length, s.objs.at(-1).name); assert.equal(s.layers, 2); assert.equal(s.objs.length, 3);
  // simplify via panel
  await page.click('text=Simplify path');
  // export png
  await page.click('button:has-text("Export")');
  const dl = page.waitForEvent('download');
  await page.click('.modal button.primary');
  const d = await dl; console.log('download', d.suggestedFilename());
  await page.waitForTimeout(300);
  await page.screenshot({ path: 'e2e/export-dialog.png' });
  await page.keyboard.press('Escape');
  // timeline play
  await page.click('button[title="Play (Space)"]'); await page.waitForTimeout(700); await page.click('button[title="Pause (Space)"]');
  console.log('time', await page.evaluate(() => document.querySelector('.timecode').textContent));
  await page.keyboard.press('Control+0');
  await page.screenshot({ path: 'e2e/final.png' });
  console.log('errors', JSON.stringify(errors)); assert.deepEqual(errors, []); console.log('SMOKE OK');
  await browser.close();
})();
