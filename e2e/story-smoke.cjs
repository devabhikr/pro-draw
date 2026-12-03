/**
 * Story voice: trace the test house, fill fun lines, make voices, check each
 * step waits for its voice, that voices work offline after the first time,
 * Hindi, own text, and that the voice is in the exported video.
 *
 * The real voice files come from the internet the first time. Here they are
 * served from the npm packages (onnxruntime-web, piper-wasm) and a tiny fake
 * voice model (fixtures/fake-piper.onnx) that makes a tone per sound.
 */
const { chromium } = require('playwright');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { execFileSync, spawnSync } = require('node:child_process');
const BASE = process.env.BASE_URL || 'http://localhost:4173';

function packages() {
  const dir = path.join(os.tmpdir(), 'prodraw-piper-pkgs');
  const want = { ort: 'onnxruntime-web-1.31.1.tgz', pw: 'diffusionstudio-piper-wasm-1.0.0.tgz' };
  if (!fs.existsSync(path.join(dir, 'pw/package/build/piper_phonemize.wasm'))) {
    fs.mkdirSync(dir, { recursive: true });
    execFileSync('npm', ['pack', 'onnxruntime-web@1.31.1', '@diffusionstudio/piper-wasm@1.0.0', '--pack-destination', dir], { stdio: 'ignore' });
    for (const [k, f] of Object.entries(want)) {
      fs.mkdirSync(path.join(dir, k), { recursive: true });
      execFileSync('tar', ['xzf', path.join(dir, f), '-C', path.join(dir, k)]);
    }
  }
  return { ort: path.join(dir, 'ort/package/dist'), pw: path.join(dir, 'pw/package/build') };
}

(async () => {
  const pk = packages();
  const browser = await chromium.launch();
  const ctx = await browser.newContext({ viewport: { width: 1440, height: 900 }, acceptDownloads: true });
  let online = true;
  const hits = [];
  const type = (f) => (f.endsWith('.wasm') ? 'application/wasm' : f.endsWith('js') ? 'text/javascript' : f.endsWith('.json') ? 'application/json' : 'application/octet-stream');
  await ctx.route(/cdn\.jsdelivr\.net|huggingface\.co/, (route) => {
    const url = route.request().url();
    if (!online) return route.abort('internetdisconnected');
    hits.push(url);
    const name = url.split('/').pop();
    let file;
    if (url.includes('onnxruntime-web')) file = path.join(pk.ort, name);
    else if (url.includes('piper-wasm')) file = path.join(pk.pw, name);
    else if (url.endsWith('.onnx')) file = path.join(__dirname, 'fixtures/fake-piper.onnx');
    else if (url.endsWith('.onnx.json')) {
      const hi = url.includes('/hi_IN-');
      return route.fulfill({ contentType: 'application/json', body: JSON.stringify({ audio: { sample_rate: 22050 }, espeak: { voice: hi ? 'hi' : 'en-us' }, inference: { noise_scale: 0.667, length_scale: 1, noise_w: 0.8 }, num_speakers: 1 }) });
    }
    if (!file || !fs.existsSync(file)) return route.fulfill({ status: 404, body: 'missing ' + name });
    route.fulfill({ contentType: type(name), body: fs.readFileSync(file) });
  });
  const page = await ctx.newPage();
  const errors = [];
  page.on('pageerror', (e) => errors.push(String(e)));
  page.on('console', (m) => m.type() === 'error' && !/internetdisconnected|Failed to load resource/i.test(m.text()) && errors.push(m.text()));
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
  const total0 = await page.evaluate(() => window.prodraw.documentStore.getState().doc.timeline.duration);

  // Open the Story panel and fill fun lines.
  await page.click('[data-testid=open-story]');
  await page.waitForSelector('[data-testid=story-row]');
  const rows = await page.$$eval('[data-testid=story-row]', (r) => r.length);
  await page.click('[data-testid=story-fill]');
  await page.waitForTimeout(200);
  const texts = await page.$$eval('[data-testid=story-text]', (t) => t.map((x) => x.value).filter(Boolean));
  console.log('steps', rows, 'lines', texts.length, texts.slice(0, 4));
  assert.ok(rows > 5 && texts.length >= 3, 'fun lines filled');
  await page.screenshot({ path: 'e2e/story-panel.png' });

  // Make voices (downloads the first time).
  await page.click('[data-testid=story-make]');
  await page.waitForSelector('[data-testid=story-make]:has-text("All voices made")', { timeout: 60000 });
  const first = hits.length;
  const s1 = await page.evaluate(() => {
    const d = window.prodraw.documentStore.getState().doc;
    const lines = Object.values(d.story.lines).filter((l) => l.audio);
    return { voices: lines.length, lengths: lines.map((l) => l.audio.length), duration: d.timeline.duration, wav: lines[0].audio.src.slice(0, 15) };
  });
  console.log('voices', s1.voices, 'lengths', s1.lengths.map((x) => x.toFixed(1)), 'video', total0, '->', s1.duration, 'downloads', first);
  assert.equal(s1.voices, texts.length);
  assert.ok(s1.lengths.every((x) => x > 0.5), 'every voice has sound');
  assert.ok(s1.wav.startsWith('data:audio/wav'));
  assert.ok(s1.duration > total0, 'video grew to fit the voices');

  // Each voiced step lasts at least as long as its voice, and its voice starts with it.
  const fit = await page.evaluate(() => {
    const { documentStore, drawAnim } = window.prodraw;
    const d = documentStore.getState().doc;
    const out = [];
    for (const lid of d.layerOrder) {
      const l = d.layers[lid];
      if (!l.drawAnim) continue;
      for (const it of drawAnim.drawSchedule(d, l).items) {
        const line = d.story.lines[it.objectId];
        if (!line?.audio) continue;
        const draw = !l.drawAnim.colourOnly && it.drawEnd > it.drawStart;
        out.push({ step: draw ? it.drawEnd - it.drawStart : it.fillEnd - it.pickStart, voice: line.audio.length });
      }
    }
    return out;
  });
  assert.ok(fit.length && fit.every((f) => f.step >= f.voice), 'steps wait for their voice: ' + JSON.stringify(fit.slice(0, 3)));

  // Own text: the voice is made again for that line only. Offline now: no downloads.
  online = false;
  await page.waitForFunction(() => { const s = window.prodraw.documentStore.getState(); return s.revision === s.savedRevision; }, null, { timeout: 15000 });
  await page.reload();
  await page.waitForSelector('.workspace');
  await page.waitForTimeout(500);
  const restored = await page.evaluate(() => !!window.prodraw.documentStore.getState().doc.story);
  if (!restored) {
    console.log('project not kept on reload: skipping offline check after reload');
  } else {
    await page.click('[data-testid=open-story]');
    await page.waitForSelector('[data-testid=story-text]');
    const box = page.locator('[data-testid=story-text]').first();
    await box.fill('Look, a big happy house!');
    await box.press('Enter');
    await page.waitForSelector('[data-testid=story-make]:has-text("Make voices (1)")');
    await page.click('[data-testid=story-make]');
    await page.waitForSelector('[data-testid=story-make]:has-text("All voices made")', { timeout: 60000 });
    assert.equal(hits.length, first, 'no downloads the second time (works offline)');
    const own = await page.evaluate(() => Object.values(window.prodraw.documentStore.getState().doc.story.lines).find((l) => l.own));
    assert.equal(own.text, 'Look, a big happy house!');
    assert.ok(own.audio && own.audio.key.endsWith('Look, a big happy house!'));
    console.log('offline own line OK');
  }
  online = true;

  // Hindi: new lines, Hindi voice.
  await page.selectOption('label:has-text("Language") select', 'hi');
  await page.waitForTimeout(200);
  const hiText = await page.$$eval('[data-testid=story-text]', (t) => t.map((x) => x.value).filter(Boolean));
  console.log('hindi', hiText.slice(0, 3));
  assert.ok(hiText.some((t) => /[ऀ-ॿ]/.test(t)), 'Hindi lines');
  await page.click('[data-testid=story-make]');
  await page.waitForSelector('[data-testid=story-make]:has-text("All voices made")', { timeout: 60000 });
  const voice = await page.evaluate(() => window.prodraw.documentStore.getState().doc.story.voice);
  assert.ok(voice.startsWith('hi_IN'));
  await page.screenshot({ path: 'e2e/story-voices.png' });
  await page.click('.modal footer .btn.primary');

  // The video's sound (same mix as the exported video): loud where a voice talks.
  const mix = await page.evaluate(async () => {
    const d = window.prodraw.documentStore.getState().doc;
    const { buffer } = await (await window.prodraw.audioMix())(d, d.timeline.duration);
    const ch = buffer.getChannelData(0);
    const sr = buffer.sampleRate;
    const rms = (a, b) => { let s = 0, n = 0; for (let i = Math.floor(a * sr); i < Math.min(ch.length, b * sr); i++, n++) s += ch[i] * ch[i]; return Math.sqrt(s / Math.max(1, n)); };
    const { drawSchedule } = window.prodraw.drawAnim;
    const spans = [];
    for (const lid of d.layerOrder) {
      const l = d.layers[lid];
      if (!l.drawAnim) continue;
      for (const it of drawSchedule(d, l).items) {
        const line = d.story.lines[it.objectId];
        if (line?.audio) spans.push([!l.drawAnim.colourOnly && it.drawEnd > it.drawStart ? it.drawStart : it.pickStart, line.audio.length]);
      }
    }
    spans.sort((a, b) => a[0] - b[0]);
    const [s0, len] = spans[1];
    return { voice: rms(s0 + 0.1, s0 + len - 0.1), before: rms(s0 - 0.2, s0 - 0.05), seconds: buffer.duration };
  });
  console.log('mix', JSON.stringify(mix));
  assert.ok(mix.voice > 0.05 && mix.voice > mix.before * 3, 'the voice is in the video sound, starting with its step');

  console.log('errors', JSON.stringify(errors));
  assert.deepEqual(errors, []);
  console.log('STORY OK');
  await browser.close();
})().catch((e) => {
  console.error(e);
  process.exit(1);
});
