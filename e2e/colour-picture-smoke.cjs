/**
 * Colour from picture + glitter spray: trace a flat turtle, then pick a shiny
 * coloured version of it ("Pick coloured picture…"). The brush uncovers the shiny
 * picture part by part. Then the glitter spray goes over each part, past the lines,
 * and snaps back inside. Saves frames as e2e/colour-picture-*.png; with DEMO=1 it
 * also exports a short video e2e/colour-picture-demo.mp4 (or .webm).
 */
const { chromium } = require('playwright');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const BASE = process.env.BASE_URL || 'http://localhost:4173';
// NUMBER=1: a number outline filled with a photo of balls (no spray).
const NUMBER = !!process.env.NUMBER;
const LINES = NUMBER ? 'number-one.svg' : 'turtle-flat.svg';
const COLOURED = NUMBER ? 'ball-pile.svg' : 'turtle-shiny.svg';
const OUT = NUMBER ? 'colour-picture-number' : 'colour-picture';

const png = (page, file) =>
  page.evaluate(async (svg) => {
    const im = new Image();
    im.src = 'data:image/svg+xml;base64,' + btoa(svg);
    await im.decode();
    const c = document.createElement('canvas');
    c.width = 800;
    c.height = 800;
    c.getContext('2d').drawImage(im, 0, 0);
    return c.toDataURL('image/png').split(',')[1];
  }, fs.readFileSync(path.join(__dirname, 'fixtures', file), 'utf8'));

(async () => {
  const browser = await chromium.launch();
  const page = await browser.newPage({ viewport: { width: 1440, height: 900 }, acceptDownloads: true });
  const errors = [];
  page.on('pageerror', (e) => errors.push(String(e)));
  page.on('console', (m) => m.type() === 'error' && errors.push(m.text()));
  await page.goto(BASE);
  await page.waitForSelector('.workspace');
  await page.waitForTimeout(400);

  // Trace the flat turtle.
  await page.setInputFiles('[data-testid=import-image]', { name: 'turtle.png', mimeType: 'image/png', buffer: Buffer.from(await png(page, LINES), 'base64') });
  await page.waitForTimeout(800);
  await page.click('text=Trace image…');
  await page.waitForFunction(() => /Create [1-9]/.test(document.querySelector('.modal footer .btn.primary')?.textContent || ''), null, { timeout: 30000 });
  await page.click('.modal footer .btn.primary');
  await page.waitForTimeout(400);

  // Colour only (outline there from the start), and the Colours layer active.
  const colours = await page.evaluate(() => {
    const { documentStore, selectionStore } = window.prodraw;
    documentStore.getState().apply('style', (d) => ({ ...d, style: 'colour-only' }));
    const d = documentStore.getState().doc;
    const l = d.layerOrder.map((id) => d.layers[id]).find((l) => l.drawAnim && l.drawAnim.colourOnly);
    selectionStore.getState().setActiveLayer(l.id);
    return l.id;
  });
  await page.waitForSelector('[data-testid=colour-picture]');
  await page.setInputFiles('[data-testid=colour-picture-file]', { name: 'turtle-shiny.png', mimeType: 'image/png', buffer: Buffer.from(await png(page, COLOURED), 'base64') });
  await page.waitForSelector('[data-testid=colour-picture-shine]');
  if (!NUMBER) await page.check('[data-testid=colour-picture-shine]');
  const pic = await page.evaluate((id) => {
    const p = window.prodraw.documentStore.getState().doc.layers[id].drawAnim.picture;
    return { x: p.x, y: p.y, w: p.w, h: p.h, shine: p.shine, size: p.src.length };
  }, colours);
  console.log('picture placed at', Math.round(pic.x), Math.round(pic.y), Math.round(pic.w), 'x', Math.round(pic.h), 'shine', pic.shine);
  assert.ok(pic.w > 100 && pic.h > 100 && (NUMBER || pic.shine));

  // Glitter spray at the end (Theme → Fun).
  if (!NUMBER) await page.evaluate(() => {
    const { documentStore } = window.prodraw;
    documentStore.getState().apply('spray', (d) => ({ ...d, theme: { ...d.theme, glitterSpray: true } }));
  });

  if (process.env.DEMO) {
    await page.evaluate(() => {
      const { documentStore } = window.prodraw;
      documentStore.getState().apply('fast', (d) => {
        const layers = { ...d.layers };
        for (const id of d.layerOrder) if (layers[id].drawAnim) layers[id] = { ...layers[id], drawAnim: { ...layers[id].drawAnim, fillDuration: 0.8, fillSpeed: undefined, pickDuration: 0.4, gap: 0.1, startAt: 0.4 } };
        return { ...d, layers };
      });
    });
  }
  const info = await page.evaluate(() => {
    const { documentStore, drawAnim } = window.prodraw;
    const d = documentStore.getState().doc;
    let end = 0;
    let firstFill = Infinity;
    for (const id of d.layerOrder)
      if (d.layers[id].drawAnim)
        for (const it of drawAnim.drawSchedule(d, d.layers[id]).items)
          if (it.fillEnd > it.fillStart) {
            firstFill = Math.min(firstFill, it.fillStart);
            end = Math.max(end, it.fillEnd);
          }
    return { firstFill, colourEnd: end };
  });
  console.log('first colour', info.firstFill.toFixed(1), 'colours done', info.colourEnd.toFixed(1));

  const setT = async (t) => {
    await page.evaluate((t) => window.prodraw.animationStore.getState().setTime(t), t);
    await page.waitForTimeout(200);
  };
  const scene = () => page.evaluate(() => document.querySelector('.workspace').innerHTML);
  const frame = async (name, t) => {
    const b64 = await page.evaluate(async (t) => {
      const { documentStore, renderComposite } = window.prodraw;
      const c = await renderComposite(documentStore.getState().doc, { time: t, transparent: false, noCache: true });
      return c.toDataURL('image/png').split(',')[1];
    }, t);
    fs.writeFileSync(path.join(__dirname, `${OUT}-${name}.png`), Buffer.from(b64, 'base64'));
  };

  await setT(info.firstFill + 0.4);
  let h = await scene();
  assert.ok(h.includes('<use href="#cpic-'), 'the brush uncovers the picture');
  await frame('1-colouring', info.firstFill + 0.4);
  await frame('2-half', (info.firstFill + info.colourEnd) / 2);
  await frame('3-coloured', info.colourEnd + 0.2);

  // The spray: blobs past the lines, then snapped inside.
  if (!NUMBER) {
  await setT(info.colourEnd + 2);
  h = await scene();
  assert.ok(h.includes('glitter-spray'), 'glitter blobs show');
  await frame('4-spray', info.colourEnd + 2);
  await frame('4b-spray', info.colourEnd + 4.5);
  const after = await page.evaluate(() => {
    const { documentStore } = window.prodraw;
    const d = documentStore.getState().doc;
    return d.timeline.duration;
  });
  await frame('5-sparkle', info.colourEnd + 10);
  await setT(info.colourEnd + 10);
  h = await scene();
  assert.ok(!h.includes('glitter-spray') && h.includes('-spray'), 'glitter snapped inside the parts');
  console.log('timeline', after.toFixed(1));
  }

  if (process.env.DEMO) {
    const mp4Ok = await page.evaluate(async () => typeof VideoEncoder !== 'undefined' && (await VideoEncoder.isConfigSupported({ codec: 'avc1.640028', width: 1280, height: 720, avc: { format: 'avc' } })).supported);
    const type = mp4Ok ? 'mp4' : 'webm';
    await page.click('button:has-text("Export video")');
    await page.waitForSelector('[data-testid=export-video]');
    await page.selectOption('label:has-text("Resolution") select', '720');
    await page.selectOption('label:has-text("File type") select', type);
    const [dl] = await Promise.all([page.waitForEvent('download', { timeout: 300000 }), page.click('[data-testid=export-video]')]);
    const out = path.join(__dirname, `${OUT}-demo.${type}`);
    fs.copyFileSync(await dl.path(), out);
    console.log('video', out);
  }
  assert.deepEqual(errors.filter((e) => !/favicon|404/.test(e)), []);
  await browser.close();
  console.log('colour picture smoke OK');
})().catch((e) => {
  console.error(e);
  process.exit(1);
});
