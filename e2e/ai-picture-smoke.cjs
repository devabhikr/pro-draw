/**
 * Draw with AI with your own picture: add the picture, copy the prompt (it now
 * asks the AI to trace it), paste a rough AI answer in the "parts" form with
 * wrong colours, a line drawn twice and a scribble. Checks the colours come from
 * the picture (white eyes, not black), the arm lines stop at the body, the extra
 * lines are gone, the picture is kept as a hidden sketch, and "Trace it here"
 * opens the trace window on the picture. SHOTS=dir saves screenshots.
 */
const { chromium } = require('playwright');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const BASE = process.env.BASE_URL || 'http://localhost:4173';
const SHOTS = process.env.SHOTS || '';
const PIC = path.join(__dirname, 'fixtures/ai-buddy.png');
const ANSWER = fs.readFileSync(path.join(__dirname, 'fixtures/ai-buddy-answer.txt'), 'utf8');

(async () => {
  const browser = await chromium.launch();
  const ctx = await browser.newContext({ viewport: { width: 1400, height: 900 } });
  await ctx.grantPermissions(['clipboard-read', 'clipboard-write'], { origin: BASE });
  const page = await ctx.newPage();
  const errors = [];
  page.on('pageerror', (e) => errors.push(String(e)));
  await page.goto(BASE);
  await page.waitForSelector('.workspace');
  await page.waitForTimeout(400);

  const openAi = async () => {
    await page.click('[data-testid=new-button]');
    await page.click('[data-testid=new-ai]');
    await page.setInputFiles('[data-testid=ai-picture-file]', PIC);
    await page.waitForSelector('[data-testid=ai-trace-here]');
  };
  await openAi();
  await page.click('[data-testid=ai-copy]');
  await page.waitForTimeout(200);
  const prompt = await page.evaluate(() => navigator.clipboard.readText());
  assert.ok(prompt.includes('TRACE THE PICTURE I ATTACHED'), 'prompt asks to trace the picture');
  assert.ok(prompt.includes('"parts"'), 'prompt uses parts');
  await page.fill('[data-testid=ai-answer]', ANSWER);
  if (SHOTS) await page.screenshot({ path: path.join(SHOTS, 'aipic-1-dialog.png') });
  await page.click('[data-testid=ai-open]');
  await page.waitForTimeout(800);
  const toasts = await page.locator('.toast').allInnerTexts();
  console.log('toasts:', toasts.join(' / '));

  const s = await page.evaluate(() => {
    const d = window.prodraw.documentStore.getState().doc;
    const find = (role) => d.layerOrder.find((id) => d.layers[id].steps === role);
    const L = d.layers[find('lines')];
    const C = d.layers[find('colours')];
    const sketch = d.layers[d.layerOrder[0]];
    const col = Object.fromEntries(C.objectIds.map((id) => [d.objects[id].name, d.objects[id].fill.color]));
    const lines = L.drawAnim.order.map((id) => ({ name: d.objects[id].name, closed: d.objects[id].geometry.closed }));
    return { col, lines, sketch: { guide: sketch.guide, visible: sketch.visible, type: sketch.type }, duration: d.timeline.duration };
  });
  console.log(JSON.stringify(s));
  assert.equal(s.col['left eye'], '#ffffff', 'eye white from the picture');
  assert.match(s.col['body'], /^#[0-9a-f]{6}$/);
  assert.notEqual(s.col['body'], '#43a047', 'body colour from the picture, not the colour name');
  assert.match(s.col['tummy'], /^#f/, 'tummy pale yellow');
  assert.ok(s.lines.filter((l) => l.name === 'left arm').every((l) => !l.closed), 'arm line cut at the body');
  assert.equal(s.lines.filter((l) => l.name === 'body').length, 2, 'body outline + one mouth line (copy and scribble removed)');
  assert.equal(s.lines[0].name, 'body', 'biggest part drawn first');
  assert.deepEqual(s.sketch, { guide: true, visible: false, type: 'reference' }, 'picture kept as hidden sketch');
  for (const [t, label] of [[s.duration * 0.45, 'drawing'], [s.duration, 'end']]) {
    await page.evaluate((x) => window.prodraw.animationStore.getState().setTime(x), t);
    await page.waitForTimeout(300);
    if (SHOTS) await page.screenshot({ path: path.join(SHOTS, `aipic-2-${label}.png`) });
  }
  // Show the sketch next to the result for the screenshot.
  if (SHOTS) {
    await page.evaluate(() => {
      const st = window.prodraw.documentStore.getState();
      const id = st.doc.layerOrder[0];
      st.apply('show', (d) => ({ ...d, layers: { ...d.layers, [id]: { ...d.layers[id], visible: true } } }));
    });
    await page.waitForTimeout(300);
    await page.screenshot({ path: path.join(SHOTS, 'aipic-3-with-sketch.png') });
  }

  // Trace it here: no AI, the app's own trace window opens on the picture.
  await openAi();
  await page.click('[data-testid=ai-trace-here]');
  await page.waitForSelector('text=Trace image');
  await page.waitForTimeout(2500);
  if (SHOTS) await page.screenshot({ path: path.join(SHOTS, 'aipic-4-trace-here.png') });
  const layers = await page.evaluate(() => {
    const d = window.prodraw.documentStore.getState().doc;
    return d.layerOrder.map((id) => d.layers[id].type);
  });
  assert.ok(layers.includes('reference'), 'picture imported for tracing');
  assert.deepEqual(errors, [], 'no page errors');
  await browser.close();
  console.log('ai-picture-smoke OK');
})().catch((e) => {
  console.error(e);
  process.exit(1);
});
