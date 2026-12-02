/**
 * Picture tool: import a picture, then resize it by dragging a corner (finger and
 * mouse) and move it by dragging inside. Checks the picture's pixels follow, the
 * shape stays the same, undo puts it back, "Fit to page" works, and the Pen on a
 * picture layer draws on a new drawing layer (no "not a vector layer" warning).
 * SHOTS=dir saves screenshots.
 */
const { chromium, devices } = require('playwright');
const assert = require('node:assert/strict');
const path = require('node:path');
const BASE = process.env.BASE_URL || 'http://localhost:4173';
const SHOTS = process.env.SHOTS || '';

async function pictureBuffer(page) {
  const b64 = await page.evaluate(() => {
    const c = document.createElement('canvas');
    c.width = 800;
    c.height = 600;
    const x = c.getContext('2d');
    x.fillStyle = '#ffd34d';
    x.fillRect(0, 0, 800, 600);
    x.fillStyle = '#e0457b';
    x.beginPath();
    x.arc(400, 300, 200, 0, Math.PI * 2);
    x.fill();
    return c.toDataURL('image/png').split(',')[1];
  });
  return Buffer.from(b64, 'base64');
}

async function run(kind) {
  const browser = await chromium.launch();
  const ctx = await browser.newContext(kind === 'touch' ? { ...devices['Pixel 7'] } : { viewport: { width: 1400, height: 900 } });
  const page = await ctx.newPage();
  const errors = [];
  page.on('pageerror', (e) => errors.push(String(e)));
  await page.goto(BASE);
  await page.waitForSelector('.workspace');
  await page.waitForTimeout(400);
  const cdp = kind === 'touch' ? await ctx.newCDPSession(page) : null;

  const toPage = async (p) => {
    const ws = await page.locator('.workspace').boundingBox();
    const s = await page.evaluate(([x, y]) => window.prodraw.viewStore.getState().toScreen({ x, y }), [p.x, p.y]);
    return { x: ws.x + s.x, y: ws.y + s.y };
  };
  const drag = async (a, b) => {
    const p = await toPage(a);
    const q = await toPage(b);
    const pts = Array.from({ length: 11 }, (_, i) => ({ x: p.x + ((q.x - p.x) * i) / 10, y: p.y + ((q.y - p.y) * i) / 10 }));
    if (cdp) {
      const tp = (p) => [{ x: p.x, y: p.y, id: 1, radiusX: 4, radiusY: 4, force: 0.5 }];
      await cdp.send('Input.dispatchTouchEvent', { type: 'touchStart', touchPoints: tp(pts[0]) });
      for (const p of pts.slice(1)) await cdp.send('Input.dispatchTouchEvent', { type: 'touchMove', touchPoints: tp(p) });
      await cdp.send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] });
    } else {
      await page.mouse.move(pts[0].x, pts[0].y);
      await page.mouse.down();
      for (const p of pts.slice(1)) await page.mouse.move(p.x, p.y);
      await page.mouse.up();
    }
    await page.waitForTimeout(150);
  };
  /** Box around the picture's pixels on its layer. */
  const bounds = () =>
    page.evaluate(() => {
      const d = window.prodraw.documentStore.getState().doc;
      const id = d.layerOrder.find((i) => d.layers[i].type === 'reference');
      const c = document.querySelector(`canvas.layer-canvas[data-layer="${id}"]`);
      const data = c.getContext('2d').getImageData(0, 0, c.width, c.height).data;
      let x0 = 1e9, y0 = 1e9, x1 = -1, y1 = -1;
      for (let y = 0; y < c.height; y++)
        for (let x = 0; x < c.width; x++)
          if (data[(y * c.width + x) * 4 + 3] > 128) {
            x0 = Math.min(x0, x); x1 = Math.max(x1, x); y0 = Math.min(y0, y); y1 = y;
          }
      return { x: x0, y: y0, w: x1 - x0 + 1, h: y1 - y0 + 1 };
    });
  const tool = () => page.evaluate(() => window.prodraw.toolStore.getState().active);

  await page.setInputFiles('[data-testid=import-image]', { name: 'flower.png', mimeType: 'image/png', buffer: await pictureBuffer(page) });
  await page.waitForTimeout(800);
  assert.equal(await tool(), 'picture', 'picture tool is on after import');
  await page.waitForSelector('[data-testid=picture-corner]');
  let b = await bounds();
  console.log(kind, 'imported', b);
  assert.ok(Math.abs(b.w - 800) < 3 && Math.abs(b.h - 600) < 3, 'imported at its own size');
  assert.ok(Math.abs(b.x - 560) < 3 && Math.abs(b.y - 240) < 3, 'in the middle');
  if (SHOTS) await page.screenshot({ path: path.join(SHOTS, `picture-1-imported-${kind}.png`) });

  // Make it smaller: bottom-right corner to the middle of the picture.
  await drag({ x: 1360, y: 840 }, { x: 960, y: 540 });
  b = await bounds();
  console.log(kind, 'smaller', b);
  assert.ok(Math.abs(b.w - 400) < 4 && Math.abs(b.h - 300) < 4, 'half size, same shape');
  assert.ok(Math.abs(b.x - 560) < 3 && Math.abs(b.y - 240) < 3, 'top-left corner stays');

  // Bigger again from the top-left corner (keeps full quality).
  await drag({ x: 560, y: 240 }, { x: 360, y: 90 });
  b = await bounds();
  console.log(kind, 'bigger', b);
  assert.ok(Math.abs(b.w - 600) < 6 && Math.abs(b.h - 450) < 6 && Math.abs(b.x - 360) < 4, 'bigger, same shape');
  if (SHOTS) await page.screenshot({ path: path.join(SHOTS, `picture-2-resized-${kind}.png`) });

  // Move it by dragging inside.
  await drag({ x: 500, y: 300 }, { x: 700, y: 400 });
  const moved = await bounds();
  console.log(kind, 'moved', moved);
  assert.ok(Math.abs(moved.x - b.x - 200) < 4 && Math.abs(moved.y - b.y - 100) < 4, 'moved');

  // Undo goes back one step.
  await page.evaluate(() => window.prodraw.documentStore.getState().undo());
  await page.waitForTimeout(200);
  const back = await bounds();
  assert.ok(Math.abs(back.x - b.x) < 3 && Math.abs(back.y - b.y) < 3, 'undo puts it back');

  // Fit to page: as big as fits, in the middle.
  await page.click('button:has-text("Fit to page")');
  await page.waitForTimeout(200);
  b = await bounds();
  console.log(kind, 'fit', b);
  assert.ok(Math.abs(b.h - 1080) < 3 && Math.abs(b.w - 1440) < 4 && Math.abs(b.x - 240) < 4, 'fits the page');

  await page.click('button:has-text("Done")');
  assert.equal(await tool(), 'select', 'Done goes back');

  // Pen on the picture layer: a drawing layer is made, no warning.
  await page.evaluate(() => window.prodraw.toolStore.getState().setActive('pen'));
  const tapAt = async (p) => {
    const q = await toPage(p);
    if (kind === 'touch') await page.touchscreen.tap(q.x, q.y);
    else await page.mouse.click(q.x, q.y);
    await page.waitForTimeout(120);
  };
  await tapAt({ x: 700, y: 400 });
  await tapAt({ x: 900, y: 600 });
  await page.keyboard.press('Enter');
  await page.waitForTimeout(200);
  const pen = await page.evaluate(() => {
    const d = window.prodraw.documentStore.getState().doc;
    const v = d.layerOrder.map((id) => d.layers[id]);
    return { layers: v.map((l) => `${l.type}:${l.objectIds.length}`), warn: [...document.querySelectorAll('.toast')].map((t) => t.textContent).join(' | ') };
  });
  console.log(kind, 'pen', pen);
  assert.ok(!/not a vector layer/.test(pen.warn), 'no warning');
  const ri = pen.layers.findIndex((l) => l.startsWith('reference'));
  assert.ok(pen.layers.slice(ri + 1).some((l) => l === 'vector:1'), 'line drawn on a drawing layer above the picture');

  assert.deepEqual(errors, [], 'no page errors');
  await browser.close();
}

(async () => {
  await run('mouse');
  await run('touch');
  console.log('picture-smoke OK');
})().catch((e) => {
  console.error(e);
  process.exit(1);
});
