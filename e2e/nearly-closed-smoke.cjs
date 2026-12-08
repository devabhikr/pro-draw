/**
 * Tap to colour inside a traced hand-drawn outline whose ends meet but are not joined
 * (an open line). The inside must take the colour, not the whole background.
 * SHOT=path saves a screenshot after the tap.
 */
const { chromium } = require('playwright');
const assert = require('node:assert/strict');
const BASE = process.env.BASE_URL || 'http://localhost:4173';
(async () => {
  const browser = await chromium.launch();
  const page = await browser.newPage({ viewport: { width: 1280, height: 800 } });
  const errors = [];
  page.on('pageerror', (e) => errors.push(String(e)));
  await page.goto(BASE);
  await page.waitForSelector('.workspace');
  await page.waitForTimeout(400);

  // A hand-drawn mountain: one pen line whose end stops just short of its start (a small gap).
  const b64 = await page.evaluate(() => {
    const c = document.createElement('canvas');
    c.width = 800;
    c.height = 500;
    const x = c.getContext('2d');
    x.fillStyle = '#fff';
    x.fillRect(0, 0, 800, 500);
    x.lineWidth = 5;
    x.lineCap = 'round';
    x.lineJoin = 'round';
    x.strokeStyle = '#1b1b1b';
    const P = [[200, 380], [330, 250], [390, 190], [430, 155], [450, 160], [470, 175], [520, 200], [545, 215], [555, 185], [570, 175], [575, 210], [600, 240], [610, 280], [640, 315], [680, 360], [660, 350], [645, 370], [620, 388], [450, 390], [260, 389], [232, 388], [218, 386]];
    x.beginPath();
    x.moveTo(P[0][0], P[0][1]);
    for (let i = 1; i < P.length - 1; i++) x.quadraticCurveTo(P[i][0], P[i][1], (P[i][0] + P[i + 1][0]) / 2, (P[i][1] + P[i + 1][1]) / 2);
    x.lineTo(P[P.length - 1][0], P[P.length - 1][1]);
    x.stroke();
    return c.toDataURL('image/png').split(',')[1];
  });
  await page.setInputFiles('[data-testid=import-image]', { name: 'mountain.png', mimeType: 'image/png', buffer: Buffer.from(b64, 'base64') });
  await page.waitForTimeout(800);
  await page.click('[aria-label="Trace image into editable shapes"], [title="Trace image into editable shapes"]');
  await page.waitForFunction(() => /Create [1-9]/.test(document.querySelector('.modal footer .btn.primary')?.textContent || ''), null, { timeout: 30000 });
  await page.click('.modal footer .btn.primary');
  await page.waitForTimeout(500);

  const info = await page.evaluate(() => {
    const d = window.prodraw.documentStore.getState().doc;
    return Object.values(d.objects).map((o) => ({ id: o.id, closed: o.geometry.closed, fill: o.fill.kind, n: o.geometry.anchors.length, tx: o.transform }));
  });
  console.log('objects after trace', JSON.stringify(info));
  // Hide the picture so only the traced work shows.
  await page.evaluate(() => {
    const s = window.prodraw.documentStore.getState();
    const d = s.doc;
    s.apply('hide picture', (doc) => {
      const objects = { ...doc.objects };
      for (const o of Object.values(objects)) if (o.type === 'image') objects[o.id] = { ...o, visible: false };
      return { ...doc, objects };
    });
  });

  // Tap the middle of the mountain with red.
  await page.evaluate(() => {
    const t = window.prodraw.toolStore.getState();
    t.setActive('fill');
    window.prodraw.toolStore.setState({ fill: { kind: 'solid', color: '#e53935' } });
  });
  await page.waitForTimeout(200);
  const line = info.find((o) => o.n >= 3) ?? info[0];
  const target = await page.evaluate((id) => {
    const o = window.prodraw.documentStore.getState().doc.objects[id];
    const xs = o.geometry.anchors.map((a) => a.x * o.transform.scaleX + o.transform.x);
    const ys = o.geometry.anchors.map((a) => a.y * o.transform.scaleY + o.transform.y);
    return { x: (Math.min(...xs) + Math.max(...xs)) / 2, y: Math.min(...ys) * 0.3 + Math.max(...ys) * 0.7 };
  }, line.id);
  const ws = await page.locator('.workspace').boundingBox();
  const s = await page.evaluate((p) => window.prodraw.viewStore.getState().toScreen(p), target);
  await page.mouse.click(ws.x + s.x, ws.y + s.y);
  await page.waitForTimeout(300);
  const after = await page.evaluate(() => {
    const d = window.prodraw.documentStore.getState().doc;
    return { background: d.canvas.background, objs: Object.values(d.objects).filter((o) => o.type !== 'image').map((o) => ({ closed: o.geometry.closed, fill: o.fill.kind === 'solid' ? o.fill.color : o.fill.kind })) };
  });
  console.log('after tap', JSON.stringify(after));
  if (process.env.SHOT) await page.locator('.workspace').screenshot({ path: process.env.SHOT });
  assert.deepEqual(errors, []);
  assert.ok(after.objs.some((o) => o.closed && o.fill !== 'none'), 'the outline inside got the colour');
  assert.notEqual(after.background.toLowerCase(), '#e53935', 'background stays as it was');
  console.log('nearly-closed smoke OK');
  await browser.close();
})().catch((e) => {
  console.error(e);
  process.exit(1);
});
