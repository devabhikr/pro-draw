/**
 * Shapes: trace the test house, turn "Shapes" on in the Theme panel, then check
 * that clear shapes (the house has squares and rectangles) glow and get their
 * name, the "Shapes we drew!" card, and the story lines.
 * Saves frames as e2e/shapes-*.png.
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
    fs.writeFileSync(path.join(__dirname, `shapes-${name}.png`), Buffer.from(png, 'base64'));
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
  await page.check('[data-testid=game-shapes] input');
  await page.click('.modal footer .btn.primary');
  const named = await page.evaluate(() => {
    const { documentStore, drawAnim } = window.prodraw;
    const d = documentStore.getState().doc;
    const out = [];
    let total = 0;
    for (const id of d.layerOrder) {
      const l = d.layers[id];
      if (!l.drawAnim) continue;
      const s = drawAnim.drawSchedule(d, l);
      total = Math.max(total, s.total);
      for (const it of s.items) if (it.shape) out.push({ kind: it.shape, at: it.shapeAt });
    }
    return { list: out.sort((a, b) => a.at - b.at), total, dur: d.timeline.duration };
  });
  console.log('named', named.list.map((n) => `${n.kind}@${n.at.toFixed(1)}`).join(' '), 'video', before.dur, '->', named.dur);
  assert.ok(named.list.length >= 1, 'some shapes are named');
  assert.equal(new Set(named.list.map((n) => n.kind)).size, named.list.length, 'each shape once');

  const first = named.list[0];
  await setT(first.at + 0.6);
  let h = await scene();
  assert.ok(h.includes('shape-name') && h.includes('#ffb703'), 'name and glow');
  const label = await page.evaluate(() => document.querySelector('svg[data-draw-tools] .shape-name text')?.textContent);
  console.log('label', label);
  await frame('name', first.at + 0.6);

  const t = named.total + 0.3 + 0.4 + (named.list.length - 1) * 0.8 + 0.5;
  await setT(t);
  h = await scene();
  assert.ok(h.includes('shape-recap') && h.includes('Shapes we drew!'), 'shapes card');
  await frame('card', t);

  await page.click('[data-testid=open-story]');
  await page.click('[data-testid=story-fill]');
  await page.waitForTimeout(200);
  const lines = await page.$$eval('[data-testid=story-text]', (t) => t.map((x) => x.value).filter(Boolean));
  console.log('story', lines.filter((l) => /Look, a|This shape|Can you see/.test(l)));
  assert.ok(lines.some((l) => /Look, a|This shape|Can you see/.test(l)), 'shape lines');
  await page.click('.modal footer .btn.primary');

  assert.deepEqual(errors, []);
  console.log('shapes smoke: OK');
  await browser.close();
})().catch((e) => {
  console.error(e);
  process.exit(1);
});
