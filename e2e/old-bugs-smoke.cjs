/**
 * Small old bugs that were found in a check of the whole app (December 2026).
 * Every check drives the real app; all of them failed before the fixes.
 */
const { chromium } = require('playwright');
const assert = require('node:assert/strict');
const BASE = process.env.BASE_URL || 'http://localhost:4173';
(async () => {
  const browser = await chromium.launch({ args: ['--use-fake-device-for-media-stream', '--use-fake-ui-for-media-stream'] });
  const ctx = await browser.newContext({ viewport: { width: 1500, height: 900 }, permissions: ['microphone'] });
  await ctx.addInitScript(() => localStorage.setItem('prodraw.prefs.v1', JSON.stringify({ allTools: true })));
  const page = await ctx.newPage();
  page.setDefaultTimeout(8000);
  const errors = [];
  page.on('pageerror', (e) => errors.push(String(e)));
  await page.goto(BASE);
  await page.waitForSelector('.workspace');
  await page.waitForTimeout(400);
  const failed = [];
  const check = async (name, fn) => {
    try {
      await fn();
      console.log('ok  ', name);
    } catch (e) {
      failed.push(name);
      console.log('FAIL', name, '-', e.message.split('\n')[0]);
    }
  };
  const wait = (ms) => page.waitForTimeout(ms);
  /** Alpha of a painting layer's pixel on the page now. */
  const alpha = (id, x, y) => page.evaluate(([id, x, y]) => { const c = document.querySelector(`canvas[data-layer="${id}"]`); return c.getContext('2d').getImageData(x, y, 1, 1).data[3]; }, [id, x, y]);

  const RED = Buffer.from(await page.evaluate(() => {
    const c = document.createElement('canvas');
    c.width = 1920;
    c.height = 1080;
    const x = c.getContext('2d');
    x.fillStyle = '#ff0000';
    x.fillRect(0, 0, 1920, 1080);
    return c.toDataURL('image/png').split(',')[1];
  }), 'base64');
  await page.setInputFiles('[data-testid=import-image]', { name: 'red.png', mimeType: 'image/png', buffer: RED });
  await wait(800);
  const pic = await page.evaluate(() => { const d = window.prodraw.documentStore.getState().doc; return d.layerOrder.find((id) => d.layers[id].type === 'reference'); });

  await check('a picture is whole again after the page was smaller', async () => {
    assert.equal(await alpha(pic, 1800, 500), 255);
    await page.evaluate(() => window.prodraw.documentStore.getState().apply('page', (d) => ({ ...d, canvas: { ...d.canvas, width: 1080, height: 1920 } })));
    await wait(300);
    await page.click('[title^="Undo"]');
    await wait(300);
    assert.equal(await alpha(pic, 1800, 500), 255, 'the right side of the picture is gone');
  });

  await check('undo takes "Paint like a painter" off', async () => {
    const src = `data:image/png;base64,${RED.toString('base64')}`;
    await page.evaluate((src) => window.prodraw.documentStore.getState().apply('Paint like a painter', (d) => ({ ...d, painter: { src, eyes: [], lips: null, pots: true, seconds: 20 }, timeline: { ...d.timeline, duration: 20 } })), src);
    await page.click('[title^="Undo"]');
    assert.equal(await page.evaluate(() => !!window.prodraw.documentStore.getState().doc.painter), false, 'the painter is still on');
    await page.evaluate(() => window.prodraw.documentStore.getState().doc.painter && window.prodraw.documentStore.setState((s) => ({ doc: { ...s.doc, painter: undefined } })));
  });

  await check('merge down keeps a see-through layer as it looks', async () => {
    await page.evaluate(() => {
      const s = window.prodraw.documentStore.getState();
      const mk = (id, opacity) => ({ id, name: id, type: 'raster', visible: true, locked: false, opacity, blendMode: 'normal', objectIds: [], parentId: null, assetId: null });
      s.apply('two layers', (d) => ({ ...d, layers: { ...d.layers, low: mk('low', 1), high: mk('high', 0.5) }, layerOrder: [...d.layerOrder, 'low', 'high'] }));
      window.prodraw.selectionStore.getState().setActiveLayer('high');
    });
    await wait(200);
    await page.evaluate(() => { const x = document.querySelector('canvas[data-layer="high"]').getContext('2d'); x.fillStyle = '#0000ff'; x.fillRect(0, 0, 200, 200); });
    await page.click('[title^="Merge"], [aria-label^="Merge"]');
    await wait(500);
    const a = await alpha('low', 50, 50);
    assert.ok(Math.abs(a - 128) < 4, `alpha is ${a}, not 128`);
  });

  await check('one undo takes back only the slider just moved', async () => {
    await page.evaluate(() => window.prodraw.documentStore.getState().apply('Name', (d) => ({ ...d, name: 'Kept' })));
    const moved = await page.evaluate(() => {
      const label = [...document.querySelectorAll('label, .slider, .field')].find((e) => /Layer opacity/.test(e.textContent) && e.querySelector('input[type=range]'));
      const r = label.querySelector('input[type=range]');
      Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value').set.call(r, '40');
      r.dispatchEvent(new Event('input', { bubbles: true }));
      const moving = !!window.prodraw.documentStore.getState().txBase;
      document.querySelector('[title^="Undo"]').click();
      return moving;
    });
    assert.ok(moved, 'the slider was moving');
    assert.equal(await page.evaluate(() => window.prodraw.documentStore.getState().doc.name), 'Kept', 'undo took back two steps');
  });

  await check('opening another project starts at 0, stopped', async () => {
    await page.evaluate(() => { window.prodraw.animationStore.getState().setTime(7); window.prodraw.animationStore.getState().setPlaying(true); });
    const file = await page.evaluate(() => { const d = window.prodraw.documentStore.getState().doc; return JSON.stringify({ ...d, id: 'p-other', name: 'Other' }); });
    await page.evaluate(() => window.prodraw.uiStore.getState().openDialog('open'));
    await page.setInputFiles('input[type=file][accept*=".prodraw"]', { name: 'other.prodraw.json', mimeType: 'application/json', buffer: Buffer.from(file) });
    await page.waitForFunction(() => window.prodraw.documentStore.getState().doc.name.startsWith('Other'));
    await wait(200);
    const a = await page.evaluate(() => { const s = window.prodraw.animationStore.getState(); return [s.time, s.playing]; });
    assert.deepEqual(a, [0, false]);
  });

  await check('tapping a number field and leaving it changes nothing', async () => {
    const steps = () => page.evaluate(() => window.prodraw.documentStore.getState().past.length);
    await page.evaluate(() => window.prodraw.uiStore.getState().openDialog(null));
    const field = page.locator('.tl-settings .field.num input').first();
    const before = await steps();
    await field.focus();
    await field.blur();
    assert.equal(await steps(), before, 'an undo step was made for nothing');
    await field.fill('33');
    await field.press('Enter');
    assert.equal(await steps(), before + 1, 'one edit is one undo step');
    assert.equal(await page.evaluate(() => window.prodraw.documentStore.getState().doc.timeline.duration), 33);
  });

  await check('closing the Sound box while recording brings the video back to normal', async () => {
    await page.click('[data-testid="open-sound"]');
    // The recorder may be in a closed part of the box.
    await page.evaluate(() => document.querySelectorAll('.dialog details').forEach((d) => (d.open = true)));
    await page.click('[data-testid="record-voice"]');
    await page.waitForSelector('.recording');
    await page.evaluate(() => window.prodraw.uiStore.getState().openDialog(null));
    await wait(200);
    const a = await page.evaluate(() => { const s = window.prodraw.animationStore.getState(); return [s.loop, s.playing]; });
    assert.deepEqual(a, [true, false]);
  });

  assert.deepEqual(errors, []);
  await browser.close();
  if (failed.length) {
    console.error(`${failed.length} failed`);
    process.exit(1);
  }
  console.log('old-bugs smoke OK');
})().catch((e) => {
  console.error(e);
  process.exit(1);
});
