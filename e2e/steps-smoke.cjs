/**
 * Steps tool (draw by hand), on a phone with a finger and on a computer with a mouse:
 * load a house sketch, drag over its lines one step at a time (square, roof, window,
 * door), then tap the parts in order to colour them. Checks the steps and colour
 * order are saved, closed shapes close, open roof ends join the square, colour stays
 * inside each part (window not painted over by the wall colour), the sketch is not in
 * the video, and playback draws then colours. SHOTS=dir saves screenshots.
 */
const { chromium, devices } = require('playwright');
const assert = require('node:assert/strict');
const path = require('node:path');
const BASE = process.env.BASE_URL || 'http://localhost:4173';
const SHOTS = process.env.SHOTS || '';

// House in document coordinates (canvas 1920×1080).
const H = { x0: 760, y0: 480, x1: 1160, y1: 860, apex: { x: 960, y: 260 }, win: [820, 540, 940, 660], door: [1010, 640, 1100, 860] };

/** Sketch picture: the same house as thin grey lines, drawn at canvas size. */
async function sketchBuffer(page) {
  const b64 = await page.evaluate((h) => {
    const c = document.createElement('canvas');
    c.width = 1920;
    c.height = 1080;
    const x = c.getContext('2d');
    x.fillStyle = '#fff';
    x.fillRect(0, 0, 1920, 1080);
    x.strokeStyle = '#888';
    x.lineWidth = 4;
    x.strokeRect(h.x0, h.y0, h.x1 - h.x0, h.y1 - h.y0);
    x.beginPath();
    x.moveTo(h.x0, h.y0);
    x.lineTo(h.apex.x, h.apex.y);
    x.lineTo(h.x1, h.y0);
    x.stroke();
    x.strokeRect(h.win[0], h.win[1], h.win[2] - h.win[0], h.win[3] - h.win[1]);
    x.strokeRect(h.door[0], h.door[1], h.door[2] - h.door[0], h.door[3] - h.door[1]);
    return c.toDataURL('image/png').split(',')[1];
  }, H);
  return Buffer.from(b64, 'base64');
}

/** Hand-like path through corner points (small wobble, many samples). */
function handPath(corners, wobble = 1.5) {
  const out = [];
  for (let i = 0; i < corners.length - 1; i++) {
    const a = corners[i];
    const b = corners[i + 1];
    const n = Math.max(6, Math.round(Math.hypot(b.x - a.x, b.y - a.y) / 12));
    for (let k = i ? 1 : 0; k <= n; k++) {
      const t = k / n;
      out.push({ x: a.x + (b.x - a.x) * t + Math.sin(k * 1.7 + i) * wobble, y: a.y + (b.y - a.y) * t + Math.cos(k * 1.3 + i) * wobble });
    }
  }
  return out;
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
  /** Drag with one finger (touch) or the mouse along document points. */
  const drag = async (docPts) => {
    const pts = [];
    for (const p of docPts) pts.push(await toPage(p));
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
    await page.waitForTimeout(120);
  };
  const tap = async (p) => {
    const q = await toPage(p);
    if (kind === 'touch') await page.touchscreen.tap(q.x, q.y);
    else await page.mouse.click(q.x, q.y);
    await page.waitForTimeout(200);
  };
  const state = () =>
    page.evaluate(() => {
      const d = window.prodraw.documentStore.getState().doc;
      const find = (role) => d.layerOrder.find((id) => d.layers[id].steps === role);
      const L = d.layers[find('lines')];
      const C = d.layers[find('colours')];
      const objs = (l) => (l ? l.drawAnim.order.map((id) => d.objects[id]) : []);
      return {
        lines: objs(L).map((o) => ({ id: o.id, closed: o.geometry.closed, first: { x: o.geometry.anchors[0].x + o.transform.x, y: o.geometry.anchors[0].y + o.transform.y }, last: { x: o.geometry.anchors.at(-1).x + o.transform.x, y: o.geometry.anchors.at(-1).y + o.transform.y } })),
        colours: objs(C).map((o) => ({ id: o.id, color: o.fill.color, holes: (o.geometry.holes || []).length })),
        order: d.layerOrder.map((id) => d.layers[id].steps || (d.layers[id].guide ? 'sketch' : d.layers[id].name)),
        coloursAfter: C ? C.drawAnim.startAfter === L.id : false,
        duration: d.timeline.duration,
      };
    });

  // Steps tool (D on a keyboard; on a phone, from the tool strip).
  await page.click('.tool-btn[aria-label="Steps (draw by hand)"]');
  await page.waitForSelector('.steps-mode');
  await page.setInputFiles('[data-testid=sketch-input]', { name: 'house.png', mimeType: 'image/png', buffer: await sketchBuffer(page) });
  await page.waitForTimeout(800);
  // After loading, the sketch can be resized; tap Done to go back to drawing.
  await page.click('button:has-text("Done")');
  await page.waitForTimeout(200);
  // Zoom so the house fills the view (people zoom in on a phone to trace).
  await page.evaluate(() => {
    const v = window.prodraw.viewStore.getState();
    const z = Math.min(v.viewportW / 520, v.viewportH / 700);
    window.prodraw.viewStore.setState({ zoom: z, panX: v.viewportW / 2 - 960 * z, panY: v.viewportH / 2 - 560 * z });
  });
  await page.waitForTimeout(200);

  // 1 square, closed: start at top-left, go round, end just before the start.
  await drag(handPath([{ x: H.x0, y: H.y0 }, { x: H.x1, y: H.y0 }, { x: H.x1, y: H.y1 }, { x: H.x0, y: H.y1 }, { x: H.x0, y: H.y0 + 12 }]));
  // 2 roof: open, from near the left corner over the apex to near the right corner.
  await drag(handPath([{ x: H.x0 + 6, y: H.y0 - 5 }, H.apex, { x: H.x1 - 5, y: H.y0 - 6 }]));
  // 3 window, closed.
  await drag(handPath([{ x: H.win[0], y: H.win[1] }, { x: H.win[2], y: H.win[1] }, { x: H.win[2], y: H.win[3] }, { x: H.win[0], y: H.win[3] }, { x: H.win[0] + 4, y: H.win[1] + 8 }]));
  // 4 door: three sides, standing on the bottom line.
  await drag(handPath([{ x: H.door[0], y: H.door[3] - 6 }, { x: H.door[0], y: H.door[1] }, { x: H.door[2], y: H.door[1] }, { x: H.door[2], y: H.door[3] - 5 }]));
  let s = await state();
  console.log(kind, 'steps', s.lines.map((l) => (l.closed ? 'closed' : 'open')).join(' '), 'layers', s.order.join(' > '));
  assert.equal(s.lines.length, 4, 'four steps saved');
  assert.deepEqual(s.lines.map((l) => l.closed), [true, false, true, false], 'square and window close; roof and door stay open');
  assert.ok(Math.hypot(s.lines[1].first.x - H.x0, s.lines[1].first.y - H.y0) < 14, 'roof starts on the square corner');
  assert.ok(Math.hypot(s.lines[3].last.x - H.door[2], s.lines[3].last.y - H.y1) < 14, 'door ends on the bottom line');
  assert.equal(s.order[0], 'sketch', 'sketch at the bottom');
  if (SHOTS) await page.screenshot({ path: path.join(SHOTS, `steps-1-draw-${kind}.png`) });

  // 2 Colour: tap the parts in order — wall red, roof yellow, window blue, door brown.
  await page.click('.steps-mode button:has-text("2 Colour")');
  const pick = async (c) => page.click(`.kid-swatch[aria-label="Colour ${c}"]`);
  await pick('#e53935');
  await tap({ x: H.x0 + 30, y: H.y1 - 40 });
  await pick('#fdd835');
  await tap({ x: H.apex.x, y: H.y0 - 60 });
  await pick('#29b6f6');
  await tap({ x: (H.win[0] + H.win[2]) / 2, y: (H.win[1] + H.win[3]) / 2 });
  await pick('#8d5524');
  await tap({ x: (H.door[0] + H.door[2]) / 2, y: (H.door[1] + H.door[3]) / 2 });
  // Tapping the wall again with another colour changes it, and keeps it first.
  await pick('#f06292');
  await tap({ x: H.x1 - 30, y: H.y0 + 40 });
  s = await state();
  console.log(kind, 'colours', s.colours.map((c) => `${c.color}${c.holes ? `(${c.holes} hole)` : ''}`).join(' '));
  assert.deepEqual(s.colours.map((c) => c.color), ['#f06292', '#fdd835', '#29b6f6', '#8d5524'], 'colour order is the tap order; re-tap recolours');
  assert.equal(s.colours[0].holes, 1, 'the window is a hole in the wall colour');
  assert.ok(s.coloursAfter, 'colouring starts after the lines are drawn');
  if (SHOTS) await page.screenshot({ path: path.join(SHOTS, `steps-2-colour-${kind}.png`) });

  // Final frame: every part has its own colour and nothing outside the house is painted.
  const px = await page.evaluate(async (h) => {
    const p = window.prodraw;
    const d = p.documentStore.getState().doc;
    const c = await p.renderComposite(d, { time: d.timeline.duration, noCache: true });
    const g = c.getContext('2d');
    const at = (x, y) => Array.from(g.getImageData(x, y, 1, 1).data.slice(0, 3)).map((v) => v.toString(16).padStart(2, '0')).join('');
    return { wall: at(h.x0 + 40, h.y1 - 40), roof: at(h.apex.x, h.y0 - 60), window: at(880, 600), door: at(1055, 750), outside: at(300, 300), besideRoof: at(h.x0 + 10, h.y0 - 100) };
  }, H);
  console.log(kind, 'pixels', JSON.stringify(px));
  assert.equal(px.wall, 'f06292');
  assert.equal(px.roof, 'fdd835');
  assert.equal(px.window, '29b6f6');
  assert.equal(px.door, '8d5524');
  assert.equal(px.outside, 'ffffff', 'the sketch is not in the video and nothing is painted outside');
  assert.equal(px.besideRoof, 'ffffff');

  // Speed 2×, then play: hand draws, then colours; the sketch hides while playing.
  const before = await page.evaluate(() => {
    const d = window.prodraw.documentStore.getState().doc;
    return d.layers[d.layerOrder.find((id) => d.layers[id].steps === 'lines')].drawAnim.drawSpeed;
  });
  const speed = page.locator('.tool-options .field:has-text("Speed") input');
  await speed.fill('2');
  await speed.press('Enter');
  await page.waitForTimeout(600);
  const after = await page.evaluate(() => {
    const d = window.prodraw.documentStore.getState().doc;
    return d.layers[d.layerOrder.find((id) => d.layers[id].steps === 'lines')].drawAnim.drawSpeed;
  });
  assert.ok(after > before * 1.8, `speed changes the drawing speed (${before} → ${after})`);
  await page.click('.tool-options button:has-text("Play")');
  await page.waitForTimeout(1500);
  const playing = await page.evaluate(() => ({ playing: window.prodraw.animationStore.getState().playing, sketch: getComputedStyle(document.querySelector('[data-guide]')).display, hand: !!document.querySelector('[data-draw-tools]') }));
  console.log(kind, 'while playing', JSON.stringify(playing));
  assert.ok(playing.playing && playing.sketch === 'none' && playing.hand, 'plays with the hand, sketch hidden');
  if (SHOTS) {
    // Frames: a line being drawn and a part being painted.
    await page.evaluate(() => window.prodraw.animationStore.getState().setPlaying(false));
    const total = await page.evaluate(() => window.prodraw.documentStore.getState().doc.timeline.duration);
    for (const [name, f] of [['3-drawing', 0.22], ['4-painting', 0.72]]) {
      await page.evaluate((t) => window.prodraw.animationStore.getState().setTime(t), total * f);
      await page.waitForTimeout(300);
      await page.screenshot({ path: path.join(SHOTS, `steps-${name}-${kind}.png`) });
    }
  }
  assert.deepEqual(errors, [], 'no page errors');
  await browser.close();
}

(async () => {
  for (const kind of (process.env.KINDS || 'touch,mouse').split(',')) await run(kind);
  console.log('steps smoke OK');
})().catch((e) => {
  console.error(e);
  process.exit(1);
});
