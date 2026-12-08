/**
 * Learn colours: trace the test house, turn "Learn colours" on in the Theme
 * panel, then check the big colour name when each new colour is picked, the
 * "We learned colours!" recap at the end, Hindi names, and the story lines.
 * Saves frames as e2e/learn-*.png.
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
    fs.writeFileSync(path.join(__dirname, `learn-${name}.png`), Buffer.from(png, 'base64'));
  };
  const items = () =>
    page.evaluate(() => {
      const { documentStore, drawAnim } = window.prodraw;
      const d = documentStore.getState().doc;
      const l = d.layerOrder.map((id) => d.layers[id]).find((l) => l.drawAnim && l.drawAnim.palette);
      return { dur: d.timeline.duration, items: drawAnim.drawSchedule(d, l).items.filter((i) => i.fillEnd > i.fillStart).sort((a, b) => a.pickStart - b.pickStart) };
    });

  const before = await items();
  await page.click('[data-testid=open-theme]');
  await page.check('[data-testid=game-learn] input');
  await page.check('[data-testid=fun-finish] input');
  await page.screenshot({ path: 'e2e/learn-panel.png' });
  await page.click('.modal footer .btn.primary');
  const after = await items();
  const held = after.items.filter((i) => i.hold);
  console.log('colour steps', after.items.length, 'new colours', held.length, 'video', before.dur, '->', after.dur);
  assert.ok(held.length >= 4 && held.length < after.items.length, 'each new colour once');
  assert.ok(after.dur > before.dur, 'video grows');

  // The name pops up while the tool holds the colour.
  const it = held[1];
  const from = it.pickStart;
  const holdAt = from + (it.fillStart - from - it.hold) * 0.6;
  await setT(holdAt + 0.8);
  let h = await scene();
  assert.ok(h.includes('learn-name'), 'colour name shows');
  const name = await page.evaluate(() => document.querySelector('svg[data-draw-tools] .learn-name text')?.textContent);
  console.log('name', name);
  assert.ok(/^[A-Z][a-z ]+$/.test(name), 'English colour name');
  await frame('name', holdAt + 0.8);
  await setT(holdAt - 0.3);
  assert.ok(!(await scene()).includes('learn-name'), 'not before');

  // Recap at the end, then the "Well done!" show.
  const end = await page.evaluate(() => {
    const { documentStore, drawAnim } = window.prodraw;
    const d = documentStore.getState().doc;
    let total = 0;
    for (const id of d.layerOrder) if (d.layers[id].drawAnim) total = Math.max(total, drawAnim.drawSchedule(d, d.layers[id]).total);
    return total;
  });
  // 1.15 s per colour: each name is also said out loud.
  const t = end + 0.3 + 0.4 + held.length * 1.15;
  await setT(t);
  h = await scene();
  assert.ok(h.includes('learn-recap') && h.includes('We learned colours!') && !h.includes('fun-finish'), 'recap before the end show');
  await frame('recap', t);
  await setT(t + 3);
  h = await scene();
  assert.ok(h.includes('fun-finish') && !h.includes('learn-recap'), 'then the end show');

  // Hindi names when the story is in Hindi.
  await page.click('[data-testid=open-story]');
  await page.selectOption('label:has-text("Language") select', 'hi');
  await page.waitForTimeout(200);
  const lines = await page.$$eval('[data-testid=story-row][data-phase=colour] [data-testid=story-text]', (t) => t.map((x) => x.value).filter(Boolean));
  console.log('story', lines.slice(0, 2));
  assert.ok(lines.some((l) => /रंग/.test(l)), 'Hindi teaching lines');
  await page.click('.modal footer .btn.primary');
  await setT(holdAt + 0.8);
  const hiName = await page.evaluate(() => document.querySelector('svg[data-draw-tools] .learn-name text')?.textContent);
  console.log('hindi name', hiName);
  assert.ok(/[\u0900-\u097F]/.test(hiName), 'Hindi colour name');
  await frame('name-hi', holdAt + 0.8);

  assert.deepEqual(errors, []);
  console.log('learn smoke: OK');
  await browser.close();
})().catch((e) => {
  console.error(e);
  process.exit(1);
});
