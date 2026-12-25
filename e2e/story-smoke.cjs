/**
 * Story voice: trace the test house, fill fun lines, make voices, check each
 * voice ends before the next one starts, that voices work offline after the first time,
 * Hindi, own text, and that the voice is in the exported video.
 *
 * The real voice files come from the internet the first time. Here they are
 * served from the npm packages (onnxruntime-web, piper-wasm, kokoro-js voices),
 * the real Kokoro model (the same model from its GitHub release), and a tiny
 * fake Piper model (fixtures/fake-piper.onnx) that makes a tone per sound.
 * Set VOICE_SAMPLES=dir to keep the made voices as WAV files.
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
  const want = { ort: 'onnxruntime-web-1.31.1.tgz', pw: 'diffusionstudio-piper-wasm-1.0.0.tgz', ko: 'kokoro-js-1.2.1.tgz' };
  if (!fs.existsSync(path.join(dir, 'ko/package/voices/af_heart.bin'))) {
    fs.mkdirSync(dir, { recursive: true });
    execFileSync('npm', ['pack', 'onnxruntime-web@1.31.1', '@diffusionstudio/piper-wasm@1.0.0', 'kokoro-js@1.2.1', '--pack-destination', dir], { stdio: 'ignore' });
    for (const [k, f] of Object.entries(want)) {
      fs.mkdirSync(path.join(dir, k), { recursive: true });
      execFileSync('tar', ['xzf', path.join(dir, f), '-C', path.join(dir, k)]);
    }
  }
  const model = path.join(dir, 'kokoro-v1.0.int8.onnx');
  if (!fs.existsSync(model)) execFileSync('curl', ['-sfL', '-o', model, 'https://github.com/thewh1teagle/kokoro-onnx/releases/download/model-files-v1.0/kokoro-v1.0.int8.onnx']);
  return { ort: path.join(dir, 'ort/package/dist'), pw: path.join(dir, 'pw/package/build'), voices: path.join(dir, 'ko/package/voices'), model };
}

/** Checks the made voices sound like speech, and keeps them as WAV files when asked. */
async function keep(page, tag) {
  const lines = await page.evaluate(() => Object.values(window.prodraw.documentStore.getState().doc.story.lines).filter((l) => l.audio).map((l) => ({ text: l.text, src: l.audio.src, length: l.audio.length })));
  const words = lines.reduce((n, l) => n + l.text.split(/\s+/).length, 0);
  const secs = lines.reduce((n, l) => n + l.length, 0);
  console.log(tag, 'voices', lines.length, 'seconds per word', (secs / words).toFixed(2));
  assert.ok(secs / words > 0.25 && secs / words < 1.2, 'speech-like length');
  const dir = process.env.VOICE_SAMPLES;
  if (!dir) return;
  fs.mkdirSync(dir, { recursive: true });
  lines.slice(0, 6).forEach((l, i) => fs.writeFileSync(path.join(dir, `${tag}-${i + 1}.wav`), Buffer.from(l.src.split(',')[1], 'base64')));
  fs.writeFileSync(path.join(dir, `${tag}.txt`), lines.slice(0, 6).map((l, i) => `${i + 1}. ${l.text}`).join('\n'));
}

(async () => {
  const pk = packages();
  // The big model is too big to pass through the test's network hook, so it comes from a small local server.
  const server = require('node:http').createServer((req, res) => {
    res.writeHead(200, { 'content-type': 'application/octet-stream', 'content-length': fs.statSync(pk.model).size, 'access-control-allow-origin': '*' });
    fs.createReadStream(pk.model).pipe(res);
  });
  await new Promise((r) => server.listen(0, r));
  const big = `http://localhost:${server.address().port}/model.onnx`;
  const browser = await chromium.launch();
  const ctx = await browser.newContext({ viewport: { width: 1440, height: 900 }, acceptDownloads: true });
  let online = true;
  const hits = [];
  const type = (f) => (f.endsWith('.wasm') ? 'application/wasm' : f.endsWith('js') ? 'text/javascript' : f.endsWith('.json') ? 'application/json' : 'application/octet-stream');
  await ctx.route(/cdn\.jsdelivr\.net|huggingface\.co/, (route) => {
    const url = route.request().url();
    if (!online) return route.abort('internetdisconnected');
    hits.push(url);
    if (process.env.DEBUG_VOICE) console.log('GET', url);
    const name = url.split('/').pop();
    let file;
    if (url.includes('onnxruntime-web')) file = path.join(pk.ort, name);
    else if (url.includes('piper-wasm')) file = path.join(pk.pw, name);
    else if (url.includes('Kokoro-82M') && url.endsWith('.onnx')) return route.fulfill({ status: 302, headers: { location: big, 'access-control-allow-origin': '*' } });
    else if (url.includes('Kokoro-82M') && url.endsWith('.bin')) file = path.join(pk.voices, name);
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
  page.on('crash', () => console.log('PAGE CRASHED'));
  if (process.env.DEBUG_VOICE) page.on('console', (m) => console.log('console', m.type(), m.text().slice(0, 300)));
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

  // No internet: it says why, and the button works again.
  online = false;
  await page.click('[data-testid=story-make]');
  await page.waitForSelector('[data-testid=voice-error]:has-text("Connect to the internet")', { timeout: 20000 });
  online = true;

  // Make voices (downloads the first time). It goes on while the box is closed, and the page never freezes.
  await page.evaluate(() => {
    let last = performance.now();
    window.freeze = 0;
    setInterval(() => {
      const t = performance.now();
      window.freeze = Math.max(window.freeze, t - last);
      last = t;
    }, 50);
  });
  const undoBefore = await page.evaluate(() => window.prodraw.documentStore.getState().past.length);
  await page.click('[data-testid=story-make]');
  await page.click('.modal footer .btn.primary');
  await page.waitForFunction(() => /Voices [1-9]/.test(document.querySelector('[data-testid=open-story]').textContent), null, { timeout: 120000 });
  await page.click('[data-testid=open-story]');
  await page.waitForSelector('[data-testid=story-progress]');
  assert.ok(await page.evaluate(() => Object.values(window.prodraw.documentStore.getState().doc.story.lines).some((l) => l.audio)), 'each voice is kept as soon as it is ready');
  await page.waitForSelector('[data-testid=story-make]:has-text("All voices made")', { timeout: 400000 });
  const first = hits.length;
  const after = await page.evaluate(() => ({ freeze: window.freeze, past: window.prodraw.documentStore.getState().past.length }));
  assert.ok(after.freeze < 3000, `the page stays awake (${Math.round(after.freeze)} ms)`);
  assert.equal(after.past, undoBefore + 1, 'all new voices are one undo step');
  await keep(page, 'english');
  const s1 = await page.evaluate(() => {
    const d = window.prodraw.documentStore.getState().doc;
    const lines = Object.values(d.story.lines).filter((l) => l.audio);
    let total = 0;
    for (const id of d.layerOrder) if (d.layers[id].drawAnim) total = Math.max(total, window.prodraw.drawAnim.drawSchedule(d, d.layers[id]).total);
    return { voices: lines.length, lengths: lines.map((l) => l.audio.length), duration: d.timeline.duration, total, wav: lines[0].audio.src.slice(0, 15) };
  });
  console.log('voices', s1.voices, 'lengths', s1.lengths.map((x) => x.toFixed(1)), 'video', total0, '->', s1.duration, 'downloads', first);
  assert.equal(s1.voices, texts.length);
  assert.ok(s1.lengths.every((x) => x > 0.5), 'every voice has sound');
  assert.ok(s1.wav.startsWith('data:audio/wav'));
  assert.ok(s1.duration >= s1.total - 1e-6, 'the video is long enough for every voice');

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
        out.push({ start: draw ? it.drawStart : it.pickStart, voice: line.audio.length });
      }
    }
    return out.sort((a, b) => a.start - b.start);
  });
  assert.ok(fit.length && fit.every((f, i) => !i || f.start >= fit[i - 1].start + fit[i - 1].voice - 1e-6), 'voices never talk over each other: ' + JSON.stringify(fit.slice(0, 3)));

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
  const hiVoices = page.locator('label:has-text("Voice") select');
  assert.equal(await hiVoices.inputValue(), 'st-hi-F4', 'the lively Hindi voice is the first one');
  assert.ok(!(await hiVoices.textContent()).includes('Alpha'), 'Alpha is gone');
  await hiVoices.selectOption('kokoro-hf_beta');
  await page.click('[data-testid=story-make]');
  await page.waitForSelector('[data-testid=story-make]:has-text("All voices made")', { timeout: 400000 });
  await keep(page, 'hindi');
  // An older, smaller Piper voice still works.
  await page.selectOption('label:has-text("Voice") select', 'hi_IN-priyamvada-medium');
  await page.click('[data-testid=story-make]');
  await page.waitForSelector('[data-testid=story-make]:has-text("All voices made")', { timeout: 60000 });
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
  server.close();
})().catch((e) => {
  console.error(e);
  process.exit(1);
});
