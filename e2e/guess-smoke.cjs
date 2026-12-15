/**
 * Guess the colour: trace the test house, turn the game on in the Theme panel,
 * then check the question with the count down, the wrong colour (Oops!) and the
 * right colour (Great!), the voice (What colour? Oops! Great job!), picking which
 * shapes ask, the sounds, and the asking story lines.
 * Saves frames as e2e/guess-*.png. DEMO=1 also exports e2e/guess-demo.mp4 with sound.
 */
const { chromium } = require('playwright');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const { execFileSync } = require('node:child_process');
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
  assert.ok(h.includes('guess-card'), 'small finished picture in the corner');
  await frame('ask', g.pickStart + 1.2);
  await setT(g.pickStart + 5 + 1.7 * 0.75);
  h = await scene();
  assert.ok(h.includes('Oops!') && h.includes('#ff3b3b'), 'wrong colour: Oops!');
  await frame('wrong', g.pickStart + 5 + 1.7 * 0.75);
  const dip = g.pickStart + g.guess + (g.fillStart - g.pickStart - g.guess) * 0.52;
  await setT(dip + 0.3);
  h = await scene();
  assert.ok(h.includes('Great!') && !h.includes('Oops!') && !h.includes('>?<'), 'right colour: Great!');
  await frame('right', dip + 0.3);
  await page.screenshot({ path: 'e2e/guess-canvas.png' });

  // The voice: "What colour is this?" for each question, "Oops!", praise.
  const voices = () =>
    page.evaluate(() => {
      const { documentStore, audibleClips } = window.prodraw;
      return audibleClips(documentStore.getState().doc).filter((c) => c.kind === 'voice').map((c) => [c.src, +c.start.toFixed(2)]);
    });
  let v = await voices();
  console.log('voice clips', v.length, v.slice(0, 5));
  assert.equal(v.filter((c) => c[0].endsWith('what-colour.mp3')).length, asked.length, 'asks out loud');
  assert.equal(v.filter((c) => c[0].endsWith('oops.mp3')).length, asked.length, 'oops out loud');

  // Only shapes I pick: none at first, then tick two with the ? buttons in the order list.
  await page.click('[data-testid=open-theme]');
  assert.ok(await page.isChecked('[data-testid=guess-voice] input'), 'voice on by default');
  await page.click('[data-testid=guess-pick] [data-value="picked"]');
  await page.screenshot({ path: 'e2e/guess-pick-panel.png' });
  await page.click('.modal footer .btn.primary');
  assert.equal((await items()).items.filter((i) => i.guess).length, 0, 'nothing picked yet');
  // Select the layer that is coloured, so its order list shows.
  await page.evaluate(() => {
    const { documentStore, selectionStore } = window.prodraw;
    const d = documentStore.getState().doc;
    const id = d.layerOrder.find((id) => d.layers[id].drawAnim && d.layers[id].drawAnim.palette && d.layers[id].drawAnim.colourOnly) || d.layerOrder.find((id) => d.layers[id].drawAnim && d.layers[id].drawAnim.palette);
    selectionStore.setState({ activeLayerId: id });
  });
  await page.waitForTimeout(200);
  const qs = page.locator('[data-testid=order-guess]');
  assert.ok((await qs.count()) >= 3, '? buttons in the order list');
  await qs.nth(1).click();
  await qs.nth(3).click();
  await page.waitForTimeout(150);
  const picked = (await items()).items.filter((i) => i.guess);
  assert.equal(picked.length, 2, 'two picked shapes ask');
  assert.equal(await page.locator('[data-testid=order-guess].on').count(), 2);
  await page.locator('.order-list').screenshot({ path: 'e2e/guess-order-list.png' });

  // Story: fill lines asks the colour.
  await page.click('[data-testid=open-story]');
  await page.click('[data-testid=story-fill]');
  await page.waitForTimeout(200);
  const lines = await page.$$eval('[data-testid=story-row][data-phase=colour] [data-testid=story-text]', (t) => t.map((x) => x.value).filter(Boolean));
  console.log('story', lines.slice(0, 3));
  assert.ok(lines.some((l) => /\?/.test(l)), 'asking lines');
  await page.click('.modal footer .btn.primary');

  if (process.env.DEMO) {
    // Short demo with sound: quick drawing, 3 s to think, the two picked shapes plus one more ask.
    await qs.nth(5).click();
    await page.evaluate(() => {
      const { documentStore, drawAnim } = window.prodraw;
      documentStore.getState().apply('fast', (d) => {
        const layers = { ...d.layers };
        for (const id of d.layerOrder) if (layers[id].drawAnim) layers[id] = { ...layers[id], drawAnim: { ...layers[id].drawAnim, drawSpeed: 2400, maxDraw: 0.45, minDraw: 0.12, fillDuration: 0.9, fillSpeed: undefined, partPause: 0, pickDuration: 0.6, gap: 0.03 } };
        return { ...d, theme: { ...d.theme, guessWait: 3 }, layers };
      });
      const d = documentStore.getState().doc;
      let total = 0;
      for (const id of d.layerOrder) if (d.layers[id].drawAnim) total = Math.max(total, drawAnim.drawSchedule(d, d.layers[id]).total);
      documentStore.getState().apply('len', (x) => ({ ...x, timeline: { ...x.timeline, duration: total + 4 } }));
    });
    const mp4Ok = await page.evaluate(async () => typeof VideoEncoder !== 'undefined' && (await VideoEncoder.isConfigSupported({ codec: 'avc1.640028', width: 1280, height: 720, avc: { format: 'avc' } })).supported);
    const type = mp4Ok ? 'mp4' : 'webm';
    await page.click('button:has-text("Export video")');
    await page.waitForSelector('[data-testid=export-video]');
    await page.selectOption('label:has-text("Resolution") select', '720');
    await page.selectOption('label:has-text("File type") select', type);
    const [dl] = await Promise.all([page.waitForEvent('download', { timeout: 600000 }), page.click('[data-testid=export-video]')]);
    const out = `e2e/guess-demo.${type}`;
    fs.copyFileSync(await dl.path(), out);
    const streams = execFileSync('ffprobe', ['-v', 'error', '-show_entries', 'stream=codec_type', '-of', 'csv=p=0', out]).toString();
    assert.ok(/audio/.test(streams), 'video has sound');
    console.log('demo', out);
    await page.keyboard.press('Escape');
  }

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
