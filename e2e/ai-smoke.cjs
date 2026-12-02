/**
 * Draw with AI, on a phone and on a computer: New → "Draw with AI", type what to
 * draw, copy the prompt, paste a typical AI chat answer (words around it, a code
 * fence, a trailing comma, a colour name), open it. Checks the lines and colours
 * are in the AI's order, colours start after the lines, playback runs without
 * errors, and the small fixes are reported. SHOTS=dir saves screenshots.
 */
const { chromium, devices } = require('playwright');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const BASE = process.env.BASE_URL || 'http://localhost:4173';
const SHOTS = process.env.SHOTS || '';
const ANSWER = fs.readFileSync(path.join(__dirname, 'fixtures/ai-cat-answer.txt'), 'utf8');

async function run(kind) {
  const browser = await chromium.launch();
  const ctx = await browser.newContext(kind === 'touch' ? { ...devices['Pixel 7'] } : { viewport: { width: 1400, height: 900 } });
  await ctx.grantPermissions(['clipboard-read', 'clipboard-write'], { origin: BASE });
  const page = await ctx.newPage();
  const errors = [];
  page.on('pageerror', (e) => errors.push(String(e)));
  await page.goto(BASE);
  await page.waitForSelector('.workspace');
  await page.waitForTimeout(400);

  await page.click('[data-testid=new-button]');
  await page.click('[data-testid=new-ai]');
  await page.fill('[data-testid=ai-subject]', 'a happy cat');
  await page.click('[data-testid=ai-copy]');
  await page.waitForTimeout(200);
  const prompt = await page.evaluate(() => navigator.clipboard.readText());
  assert.ok(prompt.includes('DRAW: a happy cat'), 'prompt copied with the subject');
  assert.ok(prompt.includes('"prodraw": "ai-drawing"') && prompt.includes('"parts"'), 'prompt shows the format');
  await page.fill('[data-testid=ai-answer]', ANSWER);
  if (SHOTS) await page.screenshot({ path: path.join(SHOTS, `ai-1-dialog-${kind}.png`) });
  await page.click('[data-testid=ai-open]');
  await page.waitForTimeout(600);
  assert.equal(await page.locator('[data-testid=ai-answer]').count(), 0, 'dialog closed');
  const toasts = await page.locator('.toast').allInnerTexts();
  console.log(kind, 'toasts:', toasts.join(' / '));
  assert.ok(toasts.some((t) => t.includes('Opened "Happy cat"')), 'opened toast');
  assert.ok(toasts.some((t) => t.includes('removed text around the JSON')), 'fixes reported');

  const s = await page.evaluate(() => {
    const d = window.prodraw.documentStore.getState().doc;
    const find = (role) => d.layerOrder.find((id) => d.layers[id].steps === role);
    const L = d.layers[find('lines')];
    const C = d.layers[find('colours')];
    return {
      name: d.name,
      lines: L.drawAnim.order.map((id) => d.objects[id].name),
      colours: C.drawAnim.order.map((id) => [d.objects[id].name, d.objects[id].fill.color]),
      after: C.drawAnim.startAfter === L.id,
      top: d.layerOrder.at(-1) === L.id,
      duration: d.timeline.duration,
    };
  });
  assert.equal(s.lines[0], 'head', 'head is drawn first');
  assert.equal(s.lines.length, 18, '16 lines, whiskers split into 2 strokes each');
  assert.deepEqual(s.colours[0], ['body', '#ffa726'], 'body coloured first');
  assert.deepEqual(s.colours[4], ['left inner ear', '#f48fb1'], 'colour name "pink" read');
  assert.ok(s.after && s.top, 'colours start after the lines; lines on top');
  console.log(kind, 'duration', s.duration, 's');

  // Play part way: lines are being drawn; later the brush colours.
  for (const [t, label] of [[s.duration * 0.3, 'drawing'], [s.duration * 0.8, 'colouring'], [s.duration, 'end']]) {
    await page.evaluate((x) => window.prodraw.animationStore.getState().setTime(x), t);
    await page.waitForTimeout(250);
    if (SHOTS) await page.screenshot({ path: path.join(SHOTS, `ai-2-${label}-${kind}.png`) });
  }
  assert.deepEqual(errors, [], 'no page errors');
  await browser.close();
}

(async () => {
  await run('touch');
  await run('mouse');
  console.log('ai-smoke OK');
})().catch((e) => {
  console.error(e);
  process.exit(1);
});
