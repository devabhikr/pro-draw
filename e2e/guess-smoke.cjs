/**
 * Guess the colour: trace the test house, turn the game on in the Theme panel,
 * then check the question with the count down, the wrong colour (Oops!) and the
 * right colour (Yes!), the sounds, and the asking story lines.
 * Saves frames as e2e/guess-*.png.
 */
const { chromium } = require('playwright');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const BASE = process.env.BASE_URL || 'http://localhost:4173';
(async () => {
  const browser = await chromium.launch();
  const page = await browser.newPage({ viewport: { width: 1440, height: 900 } });
  const errors = [];
  page.on('pageerror', (e) => errors.push(String(e)));
  page.on('console', (m) => m.type() === 'error' && errors.push(m.text()));
  await page.goto(BASE);
  await page.waitForSelector('.workspace');
  await page.waitForTimeout(400);
  const svg = fs.readFileSync(path.join(__dirname, 'fixtures/cartoon-house.svg'), 'utf8');
  const b64 = await page.evaluate(async (svg) => {
    const im = new Image();
    im.src = 'data:image/svg+xml;base64,' + btoa(svg);
    await im.decode();
    const c = document.createElement('canvas');
    c.width = 800;
    c.height = 800;
    c.getContext('2d').drawImage(im, 0, 0);
    return c.toDataURL('image/png').split(',')[1];
  }, svg);
  await page.setInputFiles('[data-testid=import-image]', { name: 'house.png', mimeType: 'image/png', buffer: Buffer.from(b64, 'base64') });
  await page.waitForTimeout(800);
  await page.click('text=Trace image…');
  await page.waitForFunction(() => /Create [1-9]/.test(document.querySelector('.modal footer .btn.primary')?.textContent || ''), null, { timeout: 30000 });
  await page.click('.modal footer .btn.primary');
  await page.waitForTimeout(400);

  const setT = async (t) => {
    await page.evaluate((t) => window.prodraw.animationStore.getState().setTime(t), t);
    await page.waitForTimeout(150);
  };
  const scene = () => page.evaluate(() => [...document.querySelectorAll('svg[data-draw-anim], svg[data-draw-tools]')].map((s) => s.innerHTML).join(''));
  const frame = async (name, t) => {
    const png = await page.evaluate(async (t) => {
      const { documentStore, renderComposite } = window.prodraw;
      const c = await renderComposite(documentStore.getState().doc, { time: t, transparent: false, noCache: true });
      return c.toDataURL('image/png').split(',')[1];
    }, t);
    fs.writeFileSync(path.join(__dirname, `guess-${name}.png`), Buffer.from(png, 'base64'));
  };
  const items = () =>
    page.evaluate(() => {
      const { documentStore, drawAnim } = window.prodraw;
      const d = documentStore.getState().doc;
      const l = d.layerOrder.map((id) => d.layers[id]).find((l) => l.drawAnim && l.drawAnim.palette);
      return { dur: d.timeline.duration, items: drawAnim.drawSchedule(d, l).items.filter((i) => i.fillEnd > i.fillStart).sort((a, b) => a.pickStart - b.pickStart) };
    });

  const before = await items();
  // Turn the game on in the Theme panel, 5 s to think.
  await page.click('[data-testid=open-theme]');
  await page.check('[data-testid=game-guess] input');
  await page.click('[data-testid=game-wait] [data-value="5"]');
  await page.screenshot({ path: 'e2e/guess-panel.png' });
  await page.click('.modal footer .btn.primary');
  const after = await items();
  const asked = after.items.filter((i) => i.guess);
  console.log('colour steps', after.items.length, 'asked', asked.length, 'video', before.dur, '->', after.dur);
  assert.ok(asked.length >= 3, 'asks before new colours');
  assert.ok(asked.length < after.items.length || after.items.length < 4, 'same colour again is not asked');
  assert.ok(after.dur > before.dur, 'video grows for the game');
  assert.ok(Math.abs(asked[0].guess - (5 + 1.7)) < 0.01);

  const g = asked[1];
  await setT(g.pickStart + 1.2);
  let h = await scene();
  assert.ok(h.includes('#ffb703') && h.includes('>?<') && h.includes('>4<'), 'glow, question mark and count down 4');
  await frame('ask', g.pickStart + 1.2);
  await setT(g.pickStart + 5 + 1.7 * 0.75);
  h = await scene();
  assert.ok(h.includes('Oops!') && h.includes('#ff3b3b'), 'wrong colour: Oops!');
  await frame('wrong', g.pickStart + 5 + 1.7 * 0.75);
  const dip = g.pickStart + g.guess + (g.fillStart - g.pickStart - g.guess) * 0.52;
  await setT(dip + 0.3);
  h = await scene();
  assert.ok(h.includes('Yes!') && !h.includes('Oops!') && !h.includes('>?<'), 'right colour: Yes!');
  await frame('right', dip + 0.3);
  await page.screenshot({ path: 'e2e/guess-canvas.png' });

  // Story: fill lines asks the colour.
  await page.click('[data-testid=open-story]');
  await page.click('[data-testid=story-fill]');
  await page.waitForTimeout(200);
  const lines = await page.$$eval('[data-testid=story-row][data-phase=colour] [data-testid=story-text]', (t) => t.map((x) => x.value).filter(Boolean));
  console.log('story', lines.slice(0, 3));
  assert.ok(lines.some((l) => /\?/.test(l)), 'asking lines');
  await page.click('.modal footer .btn.primary');

  // Off again: the normal timing comes back.
  await page.click('[data-testid=open-theme]');
  await page.uncheck('[data-testid=game-guess] input');
  await page.click('.modal footer .btn.primary');
  const off = await items();
  assert.ok(off.items.every((i) => !i.guess), 'off');

  assert.deepEqual(errors, []);
  console.log('guess smoke: OK');
  await browser.close();
})().catch((e) => {
  console.error(e);
  process.exit(1);
});
