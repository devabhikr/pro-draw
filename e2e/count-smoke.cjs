/**
 * Counting: trace the test house, turn "Counting" on in the Theme panel, then
 * check the numbers that pop on same-colour parts, the "Let's count!" card at
 * the end, and the counting story lines. Saves frames as e2e/count-*.png.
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
    fs.writeFileSync(path.join(__dirname, `count-${name}.png`), Buffer.from(png, 'base64'));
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
  await page.check('[data-testid=game-count] input');
  await page.click('.modal footer .btn.primary');
  const after = await items();
  const counted = after.items.filter((i) => i.count);
  console.log('colour steps', after.items.length, 'counted', counted.length, counted.map((i) => `${i.count}/${i.countOf}`).join(' '), 'video', before.dur, '->', after.dur);
  assert.ok(counted.length >= 2, 'some parts are counted');
  assert.ok(after.dur > before.dur, 'video grows');

  // Numbers pop on as parts are coloured and stay until the colour is done.
  const group = counted.filter((i) => i.countOf === counted[0].countOf && i.count <= i.countOf);
  const last = counted.find((i) => i.count === i.countOf);
  await setT(last.fillEnd + 0.5);
  let h = await scene();
  const nums = await page.$$eval('svg[data-draw-tools] .count-badge text', (t) => t.map((x) => x.textContent));
  console.log('badges', nums);
  assert.ok(nums.includes(String(last.countOf)) && nums.includes('1'), 'all numbers of the colour show');
  await frame('badges', last.fillEnd + 0.5);
  await setT(counted[0].fillEnd - 0.05);
  assert.ok(!(await page.$$eval('svg[data-draw-tools] .count-badge', (b) => b.length)), 'no number before it is coloured');

  // The "Let's count!" card at the end.
  const end = await page.evaluate(() => {
    const { documentStore, drawAnim } = window.prodraw;
    const d = documentStore.getState().doc;
    let total = 0;
    for (const id of d.layerOrder) if (d.layers[id].drawAnim) total = Math.max(total, drawAnim.drawSchedule(d, d.layers[id]).total);
    return total;
  });
  await setT(end + 0.3 + 2);
  h = await scene();
  assert.ok(h.includes('count-recap') && h.includes("Let's count!"), 'count card');
  const G = counted.filter((i) => i.count === 1).length;
  const tc = end + 0.3 + 0.4 + (G - 1) * 0.8 + 0.5;
  await setT(tc);
  const shown = await page.evaluate(() => document.querySelectorAll('svg[data-draw-tools] .count-recap > g').length);
  console.log('card colours', shown, 'of', G);
  assert.equal(shown, G, 'every counted colour on the card');
  await frame('card', tc);

  // Story lines count.
  await page.click('[data-testid=open-story]');
  await page.click('[data-testid=story-fill]');
  await page.waitForTimeout(200);
  const lines = await page.$$eval('[data-testid=story-row][data-phase=colour] [data-testid=story-text]', (t) => t.map((x) => x.value).filter(Boolean));
  console.log('story', lines.filter((l) => /count|One|Two|Three/i.test(l)).slice(0, 4));
  assert.ok(lines.some((l) => /Let's count|How many/.test(l)) && lines.some((l) => /^Two!/.test(l)), 'counting lines');
  await page.click('.modal footer .btn.primary');

  assert.deepEqual(errors, []);
  console.log('count smoke: OK');
  await browser.close();
})().catch((e) => {
  console.error(e);
  process.exit(1);
});
