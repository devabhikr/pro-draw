/**
 * Wrong-colour fun: trace the test house, turn it on in the Theme panel, then
 * check a big part is painted a silly colour, "Oops!", wiped, and coloured
 * right; and the story lines. Saves frames as e2e/silly-*.png.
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
    fs.writeFileSync(path.join(__dirname, `silly-${name}.png`), Buffer.from(png, 'base64'));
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
  await page.check('[data-testid=game-silly] input');
  await page.click('.modal footer .btn.primary');
  const after = await items();
  const silly = after.items.filter((i) => i.silly);
  console.log('silly parts', silly.length, silly.map((i) => i.sillyColour).join(' '), 'video', before.dur, '->', after.dur);
  assert.ok(silly.length >= 2 && silly.length <= 3);
  assert.ok(after.dur > before.dur);

  const it = silly[0];
  const fd = it.fillEnd - it.fillStart;
  const paint = Math.max(0.6, Math.min(1.6, fd * 0.6));
  const from = it.pickStart + (it.guess || 0);
  const fillOf = async () => page.evaluate((id) => {
    const el = [...document.querySelectorAll('svg[data-draw-anim] [fill]')].map((e) => e.getAttribute('fill').toLowerCase());
    return el;
  }, it.objectId);
  // Painting the silly colour.
  await setT(from + 0.8 + paint * 0.6);
  let fills = await fillOf();
  assert.ok(fills.includes(it.sillyColour), 'silly colour on the picture');
  await frame('paint', from + 0.8 + paint * 0.6);
  // Oops!
  await setT(from + 0.8 + paint + 0.6);
  let h = await scene();
  assert.ok(h.includes('Oops!'), 'Oops');
  await frame('oops', from + 0.8 + paint + 0.6);
  // Right colour at the end of the step.
  await setT(it.fillEnd + 0.2);
  h = await scene();
  assert.ok(!h.includes('Oops!'), 'Oops gone');
  await frame('right', it.fillEnd + 0.2);

  await page.click('[data-testid=open-story]');
  await page.click('[data-testid=story-fill]');
  await page.waitForTimeout(200);
  const lines = await page.$$eval('[data-testid=story-text]', (t) => t.map((x) => x.value).filter(Boolean));
  console.log('story', lines.filter((l) => /silly|No, no|wrong/.test(l)));
  assert.ok(lines.filter((l) => /silly|No, no|wrong/.test(l)).length === silly.length, 'silly lines');
  await page.click('.modal footer .btn.primary');

  assert.deepEqual(errors, []);
  console.log('silly smoke: OK');
  await browser.close();
})().catch((e) => {
  console.error(e);
  process.exit(1);
});
