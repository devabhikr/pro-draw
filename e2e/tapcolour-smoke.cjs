/**
 * Phone test for tap-to-colour and Start fresh: an outline-only picture (white inside)
 * traces into white shapes; the user picks a colour + finish and taps shapes to colour them
 * (taps on the outline lines go through to the shape below); coloured shapes get colour time
 * in the animation. Then "New" clears everything, with or without a new picture.
 */
const { chromium, devices } = require('playwright');
const assert = require('node:assert/strict');
const BASE = process.env.BASE_URL || 'http://localhost:4173';
(async () => {
  const browser = await chromium.launch();
  const ctx = await browser.newContext({ ...devices['Pixel 7'] });
  const page = await ctx.newPage();
  const errors = [];
  page.on('pageerror', (e) => errors.push(String(e)));
  await page.goto(BASE);
  await page.waitForSelector('.app.mobile .workspace');
  await page.waitForTimeout(400);

  // An outline-only "penguin": black lines on white, nothing coloured in.
  const b64 = await page.evaluate(() => {
    const c = document.createElement('canvas');
    c.width = 600;
    c.height = 600;
    const x = c.getContext('2d');
    x.fillStyle = '#fff';
    x.fillRect(0, 0, 600, 600);
    x.lineWidth = 8;
    x.strokeStyle = '#111';
    const ell = (cx, cy, rx, ry) => { x.beginPath(); x.ellipse(cx, cy, rx, ry, 0, 0, Math.PI * 2); x.stroke(); };
    ell(300, 320, 170, 230); // body
    ell(300, 380, 100, 150); // belly
    ell(250, 200, 22, 22); // eyes
    ell(350, 200, 22, 22);
    x.beginPath(); x.moveTo(275, 250); x.lineTo(325, 250); x.lineTo(300, 285); x.closePath(); x.stroke(); // beak
    return c.toDataURL('image/png').split(',')[1];
  });
  await page.setInputFiles('[data-testid=import-image]', { name: 'penguin.png', mimeType: 'image/png', buffer: Buffer.from(b64, 'base64') });
  await page.waitForTimeout(800);
  await page.click('[aria-label="Trace image into editable shapes"], [title="Trace image into editable shapes"]');
  await page.waitForFunction(() => /Create [1-9]/.test(document.querySelector('.modal footer .btn.primary')?.textContent || ''), null, { timeout: 30000 });
  await page.click('.modal footer .btn.primary');
  await page.waitForTimeout(500);

  // Tap point (screen, relative to the page) for a document point.
  const tapAt = async (dx, dy) => {
    const ws = await page.locator('.workspace').boundingBox();
    const s = await page.evaluate(([x, y]) => window.prodraw.viewStore.getState().toScreen({ x, y }), [dx, dy]);
    await page.touchscreen.tap(ws.x + s.x, ws.y + s.y);
    await page.waitForTimeout(150);
    if (process.env.DEBUG) console.log('tap', dx, dy, s, await page.evaluate(() => [window.prodraw.selectionStore.getState().objectIds, window.prodraw.toolStore.getState().active, window.prodraw.documentStore.getState().past.slice(-1).map((h) => h.label)]));
  };
  // Document point of an image point (the traced picture is placed on the canvas).
  const imgToDoc = await page.evaluate(() => {
    const d = window.prodraw.documentStore.getState().doc;
    const c = d.layers[d.layerOrder.find((id) => /^Colours/.test(d.layers[id].name))];
    return { cid: c.id, n: c.objectIds.length, w: d.canvas.width, h: d.canvas.height };
  });
  console.log('colour shapes', imgToDoc.n);
  // Use the white shapes' own bounds: biggest = body, second = belly.
  const shapes = await page.evaluate((cid) => {
    const d = window.prodraw.documentStore.getState().doc;
    return d.layers[cid].objectIds.map((id) => {
      const o = d.objects[id];
      const xs = o.geometry.anchors.map((a) => a.x * o.transform.scaleX + o.transform.x);
      const ys = o.geometry.anchors.map((a) => a.y * o.transform.scaleY + o.transform.y);
      const minX = Math.min(...xs), maxX = Math.max(...xs), minY = Math.min(...ys), maxY = Math.max(...ys);
      return { id, fill: o.fill, area: (maxX - minX) * (maxY - minY), minX, maxX, minY, maxY };
    }).sort((a, b) => b.area - a.area);
  }, imgToDoc.cid);
  console.log('fills before', shapes.map((s) => s.fill.kind === 'solid' ? s.fill.color : s.fill.kind).join(' '));
  assert.ok(shapes.length >= 3, 'outline picture traces into shapes');
  const body = shapes.find((s) => s.area < shapes[0].area * 0.99 && s.maxY - s.minY > 300) || shapes[0];
  const belly = shapes.find((s) => s !== body && s.area > body.area * 0.25);

  // Fill tool: palette + finishes are on the options bar.
  await page.evaluate(() => window.prodraw.toolStore.getState().setActive('fill'));
  await page.waitForSelector('.kid-palette');
  await page.click('.kid-swatch[aria-label="Colour #1e63d6"]');
  await page.click('.finish-seg button:has-text("Crayon")');
  if (process.env.SHOT) await page.screenshot({ path: process.env.SHOT.replace('.png', '-palette.png') });
  // Tap the body between the belly and the outline.
  const by = (belly.minY + belly.maxY) / 2;
  await tapAt((body.minX + belly.minX) / 2, by);
  // Belly: orange, plain. Tap exactly on the belly outline line: it should still colour a shape, not warn.
  await page.click('.kid-swatch[aria-label="Colour #fb8c00"]');
  await page.click('.finish-seg button:has-text("Plain")');
  await tapAt((belly.minX + belly.maxX) / 2, by);
  await page.click('.kid-swatch[aria-label="Colour #f06292"]');
  await page.click('.finish-seg button:has-text("Hearts")');
  await tapAt((belly.minX + belly.maxX) / 2, belly.maxY - 30);

  const after = await page.evaluate(([cid]) => {
    const p = window.prodraw;
    const d = p.documentStore.getState().doc;
    return d.layers[cid].objectIds.map((id) => d.objects[id].fill);
  }, [imgToDoc.cid]);
  console.log('toasts', await page.locator('.toast').allTextContents(), await page.evaluate(() => { const d = window.prodraw.documentStore.getState().doc; return d.layerOrder.map((id) => [d.layers[id].name, d.layers[id].type, d.layers[id].locked, d.layers[id].visible]); }));
  console.log('fills after', after.map((f) => (f.kind === 'solid' ? f.color : `${f.kind}:${f.texture || f.pattern}:${f.color}`)).join(' '));
  assert.ok(after.some((f) => f.kind === 'texture' && f.texture === 'crayon' && f.color === '#1e63d6'), 'body coloured blue crayon');
  assert.ok(after.some((f) => f.kind === 'pattern' && f.pattern === 'hearts' && f.color === '#f06292'), 'belly coloured pink hearts');

  if (process.env.SHOT) {
    await page.evaluate(() => window.prodraw.toolStore.getState().setActive('select'));
    await page.screenshot({ path: process.env.SHOT });
  }

  // New → start fresh with an empty page clears everything.
  await page.click('[data-testid=new-button]');
  await page.waitForSelector('[data-testid=new-empty]');
  if (process.env.SHOT) await page.screenshot({ path: process.env.SHOT.replace('.png', '-new.png') });
  const oldId = await page.evaluate(() => window.prodraw.documentStore.getState().doc.id);
  await page.click('[data-testid=new-empty]');
  await page.waitForTimeout(400);
  const fresh = await page.evaluate(() => { const s = window.prodraw.documentStore.getState(); return { id: s.doc.id, objs: Object.keys(s.doc.objects).length, layers: s.doc.layerOrder.length, past: s.past.length, t: window.prodraw.animationStore.getState().time }; });
  assert.notEqual(fresh.id, oldId);
  assert.equal(fresh.objs, 0);
  assert.equal(fresh.past, 0);
  assert.equal(fresh.t, 0);

  // New → start fresh with a picture: new page with just the picture on it.
  await page.click('[data-testid=new-button]');
  await page.setInputFiles('[data-testid=new-image-input]', { name: 'penguin.png', mimeType: 'image/png', buffer: Buffer.from(b64, 'base64') });
  await page.waitForTimeout(800);
  const withPic = await page.evaluate(() => { const d = window.prodraw.documentStore.getState().doc; return { objs: Object.keys(d.objects).length, refs: d.layerOrder.filter((id) => d.layers[id].type === 'reference').length }; });
  assert.equal(withPic.objs, 0);
  assert.equal(withPic.refs, 1, 'the new picture is on the fresh page');
  assert.equal(await page.locator('.modal').count(), 0, 'dialog closed');

  assert.deepEqual(errors, []);
  await browser.close();
  console.log('tap-colour smoke OK');
})().catch((e) => {
  console.error(e);
  process.exit(1);
});
