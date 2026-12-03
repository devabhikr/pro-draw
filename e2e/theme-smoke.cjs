/**
 * Video themes: trace the test house, then pick boards, frames, colour boxes and
 * colouring tools in the Theme panel. Checks the doc, the canvas view and the
 * rendered video frame (board colour, chalk lines, crayon box), and saves
 * frames as e2e/theme-*.png.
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

  // A time while the 3rd colour is being painted.
  const midColour = () =>
    page.evaluate(() => {
      const { documentStore, drawAnim } = window.prodraw;
      const d = documentStore.getState().doc;
      const l = d.layerOrder.map((id) => d.layers[id]).find((l) => l.drawAnim && l.drawAnim.palette);
      const items = drawAnim.drawSchedule(d, l).items.filter((i) => i.fillEnd > i.fillStart).sort((a, b) => a.fillStart - b.fillStart);
      const it = items[Math.min(2, items.length - 1)];
      return it.fillStart + (it.fillEnd - it.fillStart) * 0.5;
    });
  const frame = async (name, t) => {
    const info = await page.evaluate(async (t) => {
      const { documentStore, renderComposite } = window.prodraw;
      const c = await renderComposite(documentStore.getState().doc, { time: t, transparent: false, noCache: true });
      const px = (x, y) => Array.from(c.getContext('2d').getImageData(x, y, 1, 1).data.slice(0, 3));
      return { png: c.toDataURL('image/png').split(',')[1], w: c.width, h: c.height, mid: px(c.width * 0.5, c.height * 0.12), corner: px(4, 4) };
    }, t);
    fs.writeFileSync(path.join(__dirname, `theme-${name}.png`), Buffer.from(info.png, 'base64'));
    return info;
  };

  await page.click('[data-testid=open-theme]');
  await page.waitForSelector('[data-testid=theme-board]');
  assert.equal(await page.locator('[data-testid=theme-board] .theme-card').count(), 5);
  await page.screenshot({ path: 'e2e/theme-panel.png' });

  // Chalkboard + crayon box on the left, crayon colours.
  await page.click('[data-testid=theme-board] [data-value=chalkboard]');
  await page.click('[data-testid=theme-box] [data-value=crayons]');
  await page.click('[data-testid=theme-place] [data-value=left]');
  let theme = await page.evaluate(() => window.prodraw.documentStore.getState().doc.theme);
  assert.deepEqual(theme, { board: 'chalkboard', frame: 'none', colourBox: 'crayons', boxPlace: 'left', brush: 'crayon' });
  await page.click('.modal footer .btn.primary');
  assert.equal(await page.locator('[data-theme-part=back]').count(), 1, 'board shows on the canvas');
  // Lines show in chalk on the canvas.
  const strokes = await page.evaluate(() => [...document.querySelectorAll('.layer-svg[data-layer] path')].map((p) => p.getAttribute('stroke')).filter((s) => s && s !== 'none'));
  assert.ok(strokes.length > 0 && strokes.every((s) => s.toLowerCase() !== '#000000' && s.toLowerCase() !== '#111111'), 'no black lines on the chalkboard');
  let t = await midColour();
  let f = await frame('chalkboard', t);
  console.log('chalkboard frame', f.w, f.h, 'mid', f.mid, 'corner', f.corner);
  assert.ok(f.mid[1] > f.mid[0] && f.mid[0] < 90, 'green board behind the picture');
  // The crayon box is in the frame markup at that time.
  await page.evaluate((t) => window.prodraw.animationStore.getState().setTime(t), t);
  await page.waitForTimeout(200);
  const overlay = await page.evaluate(() => document.querySelector('[data-draw-tools]')?.innerHTML ?? '');
  assert.ok(overlay.includes('th-box-clip'), 'crayon box shows while colouring');
  await page.screenshot({ path: 'e2e/theme-canvas-chalk.png' });

  // Notebook + paint palette at the bottom + stars frame.
  await page.click('[data-testid=open-theme]');
  await page.click('[data-testid=theme-board] [data-value=notebook]');
  await page.click('[data-testid=theme-frame] [data-value=stars]');
  await page.click('[data-testid=theme-box] [data-value=palette]');
  await page.click('[data-testid=theme-place] [data-value=bottom]');
  await page.click('.modal footer .btn.primary');
  f = await frame('notebook', t);
  assert.deepEqual(f.corner.map((v) => v < 80), [true, true, true].map((_, i) => i < 2), 'dark blue star frame in the corner');

  // Easel + pencils on the right.
  await page.click('[data-testid=open-theme]');
  await page.click('[data-testid=theme-board] [data-value=easel]');
  await page.click('[data-testid=theme-frame] [data-value=none]');
  await page.click('[data-testid=theme-box] [data-value=pencils]');
  await page.click('[data-testid=theme-place] [data-value=right]');
  await page.click('.modal footer .btn.primary');
  f = await frame('easel', t);

  // Paper + wood frame + paint dishes + marker.
  await page.click('[data-testid=open-theme]');
  await page.click('[data-testid=theme-board] [data-value=paper]');
  await page.click('[data-testid=theme-frame] [data-value=wood]');
  await page.click('[data-testid=theme-box] [data-value=dishes]');
  await page.click('[data-testid=theme-place] [data-value=bottom]');
  await page.click('[data-testid=theme-tool] [data-value=marker]');
  await page.click('.modal footer .btn.primary');
  f = await frame('paper', t);

  // Undo goes back one step; the project file keeps the theme.
  await page.keyboard.press('Control+z');
  theme = await page.evaluate(() => window.prodraw.documentStore.getState().doc.theme);
  assert.equal(theme.brush, 'brush', 'undo brings back the brush');

  // Plain page again: no board on the canvas.
  await page.click('[data-testid=open-theme]');
  await page.click('[data-testid=theme-board] [data-value=none]');
  await page.click('[data-testid=theme-frame] [data-value=none]');
  await page.click('.modal footer .btn.primary');
  assert.equal(await page.locator('[data-theme-part]').count(), 0);

  assert.deepEqual(errors, []);
  console.log('theme smoke: OK');
  await browser.close();
})().catch((e) => {
  console.error(e);
  process.exit(1);
});
