/**
 * Own voice file: trace the test house, copy the step list, give one voice file
 * and a timed script, check each piece lands on its step, each voice ends
 * before the next, music gets quieter under the voice, and the video has sound.
 *
 * VOICE_FILE=x.wav SCRIPT_FILE=x.txt use your own voice and script (else a
 * made-up "voice" of beeps is used). STEPS_OUT=file writes the step list.
 * MUSIC=1 adds the built-in happy tune (or MUSIC=sounds/music/x.mp3 a ready-made one). AUTO=1 gives the made-up voice
 * a script with no times, so the app finds each line by the pauses. DEMO=1 draws faster and exports a video.
 */
const { chromium, devices } = require('playwright');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const { execFileSync } = require('node:child_process');
const BASE = process.env.BASE_URL || 'http://localhost:4173';

/** A WAV with a beep "line" at each start time (0.8 s long), quiet in between. */
function beeps(starts, total) {
  const rate = 16000;
  const n = Math.round(total * rate);
  const buf = Buffer.alloc(44 + n * 2);
  buf.write('RIFF', 0);
  buf.writeUInt32LE(36 + n * 2, 4);
  buf.write('WAVEfmt ', 8);
  buf.writeUInt32LE(16, 16);
  buf.writeUInt16LE(1, 20);
  buf.writeUInt16LE(1, 22);
  buf.writeUInt32LE(rate, 24);
  buf.writeUInt32LE(rate * 2, 28);
  buf.writeUInt16LE(2, 32);
  buf.writeUInt16LE(16, 34);
  buf.write('data', 36);
  buf.writeUInt32LE(n * 2, 40);
  starts.forEach((s, k) => {
    const len = 0.8 + 0.2 * k;
    for (let i = Math.round(s * rate); i < Math.min(n, Math.round((s + len) * rate)); i++) buf.writeInt16LE(Math.round(Math.sin((i / rate) * 2 * Math.PI * (300 + 60 * k)) * 12000), 44 + i * 2);
  });
  return buf;
}

(async () => {
  const browser = await chromium.launch();
  const ctx = await browser.newContext(process.env.PHONE ? { ...devices['Pixel 7'], acceptDownloads: true } : { viewport: { width: 1440, height: 900 }, acceptDownloads: true });
  await ctx.grantPermissions(['clipboard-read', 'clipboard-write'], { origin: BASE });
  const page = await ctx.newPage();
  const errors = [];
  page.on('pageerror', (e) => errors.push(String(e)));
  page.on('console', (m) => m.type() === 'error' && !/Failed to load resource/i.test(m.text()) && errors.push(m.text()));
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
  await page.locator('text=Trace image…').first().evaluate((b) => b.click());
  await page.waitForFunction(() => /Create [1-9]/.test(document.querySelector('.modal footer .btn.primary')?.textContent || ''), null, { timeout: 30000 });
  await page.click('.modal footer .btn.primary');
  await page.waitForTimeout(400);

  if (process.env.DEMO) {
    await page.evaluate(() => {
      window.prodraw.documentStore.getState().apply('fast', (d) => {
        const layers = { ...d.layers };
        for (const id of d.layerOrder) if (layers[id].drawAnim) layers[id] = { ...layers[id], drawAnim: { ...layers[id].drawAnim, drawSpeed: 1400, maxDraw: 1.2, minDraw: 0.3, fillDuration: 0.45, pickDuration: 0.35, gap: 0.05 } };
        return { ...d, layers };
      });
    });
  }
  if (process.env.MUSIC) {
    await page.click('[data-testid=open-sound]');
    await page.click(process.env.MUSIC === '1' ? '[data-testid="add-sfx:tune-happy"]' : `[data-testid="add-${process.env.MUSIC}"]`);
    await page.keyboard.press('Escape');
  }

  // Story panel: the voice file part is closed (off) at first.
  await page.locator('[data-testid=open-story]').evaluate((b) => b.click());
  await page.waitForSelector('[data-testid=voice-file]');
  assert.equal(await page.$eval('[data-testid=voice-file]', (e) => e.open), false, 'closed at first');
  // Opening the story fills fun lines; clear them so only the voice file talks.
  await page.evaluate(() => window.prodraw.documentStore.getState().apply('no lines', (d) => ({ ...d, story: { ...d.story, lines: {} } })));
  await page.click('[data-testid=voice-file] summary');
  await page.click('[data-testid=copy-steps]');
  const list = await page.evaluate(() => navigator.clipboard.readText());
  const phases = await page.$$eval('[data-testid=story-row]', (r) => r.map((x) => x.dataset.phase));
  console.log('steps', phases.length, '\n' + list.split('\n').slice(0, 5).join('\n'));
  assert.equal(list.split('\n').length, phases.length, 'one list line per step');
  assert.match(list, /^1\. (Draw|Colour)/);
  if (process.env.STEPS_OUT) fs.writeFileSync(process.env.STEPS_OUT, list);

  // The voice and its script.
  let voice;
  let script;
  if (process.env.VOICE_FILE) {
    voice = { name: path.basename(process.env.VOICE_FILE), mimeType: 'audio/wav', buffer: fs.readFileSync(process.env.VOICE_FILE) };
    script = fs.readFileSync(process.env.SCRIPT_FILE, 'utf8');
  } else {
    const colourAt = phases.indexOf('colour') + 1;
    const starts = [0.5, 2.5, 5, 8];
    voice = { name: 'voice.wav', mimeType: 'audio/wav', buffer: beeps(starts, 11) };
    script = process.env.AUTO
      ? `First the big house\nNow the roof\n${colourAt}. Colour it\n#2 Last one`
      : `My house video\n0:00.5 First the big house\n0:02.5 - Now the roof\n[0:05] ${colourAt}. Colour it\n0:08 #2 Last one`;
  }
  await page.setInputFiles('[data-testid=voice-file-input]', voice);
  await page.waitForSelector('[data-testid=voice-file] .small.ok');
  await page.fill('[data-testid=script-text]', script);
  await page.click('[data-testid=voice-file-use]');
  await page.waitForSelector('[data-testid=voice-file-clear]', { timeout: 30000 });
  await page.locator('[data-testid=voice-file]').scrollIntoViewIfNeeded();
  await page.screenshot({ path: process.env.PHONE ? 'e2e/voice-file-phone.png' : 'e2e/voice-file-panel.png' });

  const got = await page.evaluate(() => {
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
        out.push({ text: line.text, from: line.audio.from, voice: line.audio.length, step: draw ? it.drawEnd - it.drawStart : it.fillEnd - it.pickStart, start: draw ? it.drawStart : it.pickStart });
      }
    }
    return { out: out.sort((a, b) => a.start - b.start), on: d.story.on, duck: d.audio?.duck !== false };
  });
  console.log(got.out.map((x) => `${x.start.toFixed(1)}s voice ${x.voice.toFixed(2)} step ${x.step.toFixed(2)} "${x.text}"`).join('\n'));
  assert.ok(got.on, 'story turned on');
  const leftover = await page.evaluate(() => Object.values(window.prodraw.documentStore.getState().doc.story.lines).filter((l) => !l.audio).length);
  assert.equal(leftover, 0, 'ready-made lines with no voice are gone: only your voice talks');
  assert.ok(got.out.length >= 3 && got.out.every((x) => x.from === 'file'));
  assert.ok(got.out.every((x, i) => !i || x.start >= got.out[i - 1].start + got.out[i - 1].voice - 1e-6), 'voices never talk over each other');
  if (!process.env.VOICE_FILE) {
    // Beep k is 0.8 + 0.2k seconds: the quiet bits are cut off.
    const byText = Object.fromEntries(got.out.map((x) => [x.text, x.voice]));
    // (Each beep starts right at its time, so it gets no gap before it.)
    const tol = process.env.AUTO ? 0.08 : 0.04;
    assert.ok(Math.abs(byText['First the big house'] - 0.86) < tol, 'piece 1 trimmed: ' + byText['First the big house']);
    assert.ok(Math.abs(byText['Last one'] - 1.46) < tol, 'piece 4 trimmed: ' + byText['Last one']);
    assert.ok(byText['Colour it'], 'numbered colour step got its line');
  }
  assert.ok(got.duck, 'music goes quieter under the voice');

  await page.click('.modal footer .btn.primary');
  if (process.env.DEMO) {
    await page.evaluate(() => {
      const { documentStore, drawAnim } = window.prodraw;
      const d = documentStore.getState().doc;
      let total = 0;
      for (const id of d.layerOrder) if (d.layers[id].drawAnim) total = Math.max(total, drawAnim.drawSchedule(d, d.layers[id]).total);
      documentStore.getState().apply('len', (x) => ({ ...x, timeline: { ...x.timeline, duration: total + 1.5 } }));
    });
    const mp4Ok = await page.evaluate(async () => typeof VideoEncoder !== 'undefined' && (await VideoEncoder.isConfigSupported({ codec: 'avc1.640028', width: 1280, height: 720, avc: { format: 'avc' } })).supported);
    const type = mp4Ok ? 'mp4' : 'webm';
    await page.click('button:has-text("Export video")');
    await page.waitForSelector('[data-testid=export-video]');
    await page.selectOption('label:has-text("Resolution") select', '720');
    await page.selectOption('label:has-text("File type") select', type);
    const [dl] = await Promise.all([page.waitForEvent('download', { timeout: 300000 }), page.click('[data-testid=export-video]')]);
    const out = `e2e/voice-file-demo.${type}`;
    fs.copyFileSync(await dl.path(), out);
    const streams = execFileSync('ffprobe', ['-v', 'error', '-show_entries', 'stream=codec_type', '-of', 'csv=p=0', out]).toString();
    assert.ok(/audio/.test(streams), 'video has sound');
    console.log('video', out);
  }

  // Remove: the pieces go away.
  await page.locator('[data-testid=open-story]').evaluate((b) => b.click());
  // The voice file part stays open while the app has your voice file.
  if (!(await page.$eval('[data-testid=voice-file]', (e) => e.open))) await page.click('[data-testid=voice-file] summary');
  // The switch: off keeps the pieces for later, on brings them back.
  const onSteps = () => page.evaluate(() => Object.values(window.prodraw.documentStore.getState().doc.story.lines).filter((l) => l.audio?.from === 'file').length);
  const placed = await onSteps();
  assert.ok(placed > 0);
  await page.click('[data-testid=voice-file-on]');
  assert.equal(await onSteps(), 0, 'off');
  await page.click('[data-testid=voice-file-on]');
  assert.equal(await onSteps(), placed, 'on again');
  await page.click('[data-testid=voice-file-clear]');
  const left = await page.evaluate(() => Object.values(window.prodraw.documentStore.getState().doc.story.lines).filter((l) => l.audio?.from === 'file').length);
  assert.equal(left, 0);
  console.log('errors', JSON.stringify(errors));
  assert.deepEqual(errors, []);
  console.log('VOICE FILE OK');
  await browser.close();
})().catch((e) => {
  console.error(e);
  process.exit(1);
});
