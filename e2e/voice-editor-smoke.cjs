/**
 * Voice editor for your own voice file: a voice made of ready-made clips with a
 * mistake ("Oops") in it. Show the lines on the wave, cut the mistake out, trim the
 * quiet ends, drag a line's start, copy and paste a part, undo, then put the voice on the steps.
 *
 * PHONE=1 runs it on a phone screen. DEMO=1 records a video of the panel (e2e/voice-editor-demo.webm)
 * and saves screenshots (e2e/voice-editor-*.png).
 */
const { chromium, devices } = require('playwright');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { execFileSync } = require('node:child_process');
const BASE = process.env.BASE_URL || 'http://localhost:4173';
const CLIPS = path.join(__dirname, '../public/sounds/voice/en');

/** One voice file: lines with pauses, and an "Oops" mistake right after line 2. */
function makeVoice() {
  const parts = [
    ['gap', 1.2],
    ['hello', 0.6],
    ['lets-draw', 0.25],
    ['oops', 0.7],
    ['look', 0.6],
    ['lets-colour', 0.6],
    ['so-pretty', 0.6],
    ['well-done', 1.5],
  ];
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'voice-'));
  const rate = 24000;
  const chunks = [];
  const times = {};
  let t = 0;
  for (const [name, after] of parts) {
    if (name !== 'gap') {
      const raw = execFileSync('ffmpeg', ['-v', 'error', '-i', path.join(CLIPS, name + '.mp3'), '-ar', String(rate), '-ac', '1', '-f', 's16le', '-']);
      chunks.push(raw);
      times[name] = [t, t + raw.length / 2 / rate];
      t += raw.length / 2 / rate;
    }
    chunks.push(Buffer.alloc(Math.round(after * rate) * 2));
    t += Math.round(after * rate) / rate;
  }
  const pcm = Buffer.concat(chunks);
  const head = Buffer.alloc(44);
  head.write('RIFF', 0);
  head.writeUInt32LE(36 + pcm.length, 4);
  head.write('WAVEfmt ', 8);
  head.writeUInt32LE(16, 16);
  head.writeUInt16LE(1, 20);
  head.writeUInt16LE(1, 22);
  head.writeUInt32LE(rate, 24);
  head.writeUInt32LE(rate * 2, 28);
  head.writeUInt16LE(2, 32);
  head.writeUInt16LE(16, 34);
  head.write('data', 36);
  head.writeUInt32LE(pcm.length, 40);
  const out = path.join(dir, 'my-voice.wav');
  fs.writeFileSync(out, Buffer.concat([head, pcm]));
  return { file: out, times, total: t };
}

(async () => {
  const voice = makeVoice();
  console.log('voice', voice.total.toFixed(2), 's, oops at', voice.times.oops.map((x) => x.toFixed(2)).join('-'));
  const browser = await chromium.launch();
  const demo = !!process.env.DEMO;
  const base = process.env.PHONE ? { ...devices['Pixel 7'] } : { viewport: { width: 1280, height: 860 } };
  const ctx = await browser.newContext({ ...base, ...(demo ? { recordVideo: { dir: 'e2e/video-tmp', size: base.viewport } } : {}) });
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

  await page.locator('[data-testid=open-story]').evaluate((b) => b.click());
  await page.waitForSelector('[data-testid=voice-file]');
  await page.evaluate(() => window.prodraw.documentStore.getState().apply('no lines', (d) => ({ ...d, story: { ...d.story, lines: {} } })));
  await page.click('[data-testid=voice-file] summary');
  await page.setInputFiles('[data-testid=voice-file-input]', { name: 'my-voice.wav', mimeType: 'audio/wav', buffer: fs.readFileSync(voice.file) });
  await page.waitForSelector('[data-testid=voice-editor]');
  await page.fill('[data-testid=script-text]', "Hello!\nLet's draw!\nLook!\nLet's colour!\nSo pretty!\nWell done!");
  const ed = page.locator('[data-testid=voice-editor]');
  await ed.scrollIntoViewIfNeeded();
  const state = async () => {
    const [len, marks, steps] = await ed.evaluate((e) => [e.dataset.length, e.dataset.marks, e.dataset.steps]);
    return { len: Number(len), marks: marks ? marks.split(',').map(Number) : [], steps: steps ? steps.split(',').map(Number) : [] };
  };
  const shot = async (name) => {
    if (!demo) return;
    await page.locator('[data-testid=voice-find-lines]').scrollIntoViewIfNeeded();
    await page.waitForTimeout(250);
    await page.screenshot({ path: `e2e/voice-editor-${name}.png` });
  };
  const pause = (ms) => (demo ? page.waitForTimeout(ms) : Promise.resolve());
  let s = await state();
  assert.ok(Math.abs(s.len - voice.total) < 0.1, 'whole voice in the editor: ' + s.len);
  assert.equal(s.marks.length, 0);
  await pause(600);

  // 1. The lines on the wave.
  await page.click('[data-testid=voice-find-lines]');
  s = await state();
  console.log('marks', s.marks.join(' '), 'steps', s.steps.join(' '));
  assert.equal(s.marks.length, 6, 'a mark for each line');
  assert.ok(s.steps.every((k) => k >= 0), 'each line has a step');
  assert.ok(Math.abs(s.marks[0] - (1.2 - 0.05)) < 0.1, 'line 1 starts at the first talk');
  await shot('1-lines');
  await pause(900);

  const wave = page.locator('[data-testid=voice-wave]');
  const box = async () => wave.boundingBox();
  const xAt = async (t) => {
    const b = await box();
    const st = await state();
    return b.x + (t / st.len) * b.width;
  };
  const dragX = async (x1, x2, y) => {
    await page.mouse.move(x1, y);
    await page.mouse.down();
    for (let i = 1; i <= 8; i++) {
      await page.mouse.move(x1 + ((x2 - x1) * i) / 8, y);
      await pause(40);
    }
    await page.mouse.up();
  };

  // 2. Cut the mistake: pick "Oops" on the wave and cut it.
  const b = await box();
  const midY = b.y + b.height * 0.7;
  const [o0, o1] = voice.times.oops;
  await dragX(await xAt(o0 - 0.08), await xAt(o1 + 0.1), midY);
  assert.match(await page.textContent('[data-testid=voice-time]'), /Picked/);
  await shot('2-picked-oops');
  await pause(500);
  await page.click('[data-testid=voice-cut]');
  const afterCut = await state();
  const cutLen = o1 + 0.1 - (o0 - 0.08);
  assert.ok(Math.abs(s.len - afterCut.len - cutLen) < 0.05, `cut ${(s.len - afterCut.len).toFixed(2)} s`);
  await page.click('[data-testid=voice-find-lines]');
  const found = await state();
  assert.ok(Math.abs(found.marks[2] - (voice.times.look[0] - cutLen - 0.05)) < 0.12, 'line 3 ("Look!") starts right after the cut: ' + found.marks[2]);
  await shot('3-cut');
  await pause(900);

  // 3. Trim the quiet ends.
  await page.click('[data-testid=voice-trim]');
  const trimmed = await state();
  assert.ok(trimmed.len < found.len - 2, 'quiet ends cut: ' + trimmed.len);
  assert.ok(trimmed.marks[0] < 0.1, 'first line now starts at once');
  await shot('4-trimmed');
  await pause(900);

  // 4. Drag line 4's start a little earlier (grab its tab at the top).
  const m4 = trimmed.marks[3];
  const tabY = b.y + 9;
  await dragX((await xAt(m4)) + 6, (await xAt(m4 - 0.2)) + 6, tabY);
  const moved = await state();
  assert.ok(Math.abs(moved.marks[3] - (m4 - 0.2)) < 0.08, `mark moved ${m4.toFixed(2)} → ${moved.marks[3].toFixed(2)}`);
  assert.deepEqual(moved.marks.slice(0, 3), trimmed.marks.slice(0, 3), 'other marks stay');
  await shot('5-moved');
  await pause(900);

  // 5. Copy "Well done!" and paste it at the end; then undo.
  const last = moved.marks[5];
  await dragX(await xAt(last), await xAt(moved.len - 0.01), midY);
  await page.click('[data-testid=voice-copy]');
  await page.mouse.click((await box()).x + (await box()).width - 2, midY);
  await page.click('[data-testid=voice-paste]');
  const pasted = await state();
  assert.ok(Math.abs(pasted.len - moved.len - (moved.len - 0.01 - last)) < 0.06, 'pasted: ' + pasted.len);
  await shot('6-pasted');
  await pause(900);
  await page.click('[data-testid=voice-undo]');
  assert.ok(Math.abs((await state()).len - moved.len) < 1e-3, 'undo takes the paste back');
  await page.click('[data-testid=voice-undo]');
  assert.ok(Math.abs((await state()).marks[3] - m4) < 1e-3, 'undo takes the mark move back');
  // Redo the move by dragging again (keeps the test's moved state).
  await dragX((await xAt(m4)) + 6, (await xAt(m4 - 0.2)) + 6, tabY);
  const final = await state();

  // 6. Play a part (must not error).
  await page.click('[data-testid=voice-play]');
  await page.waitForTimeout(300);
  await page.click('[data-testid=voice-play]');

  // 7. Put the edited voice on the steps.
  await page.click('[data-testid=voice-file-use]');
  await page.waitForSelector('[data-testid=voice-file-clear]', { timeout: 30000 });
  const got = await page.evaluate(() =>
    Object.values(window.prodraw.documentStore.getState().doc.story.lines)
      .filter((l) => l.audio?.from === 'file')
      .map((l) => ({ text: l.text, len: l.audio.length })),
  );
  console.log(got.map((x) => `${x.len.toFixed(2)} "${x.text}"`).join('\n'));
  assert.equal(got.length, 6, 'six pieces');
  const total = got.reduce((a, x) => a + x.len, 0);
  assert.ok(total < final.len, 'pieces come from the edited voice');
  assert.ok(got.every((x) => x.len < 1.6), 'no piece holds the "Oops" or a long quiet bit');
  await shot('7-done');

  // Closing and opening the story panel keeps the edited voice.
  await page.click('.modal footer .btn.primary');
  await page.locator('[data-testid=open-story]').evaluate((b) => b.click());
  await page.waitForSelector('[data-testid=voice-editor]');
  assert.ok(Math.abs((await state()).len - final.len) < 1e-3, 'edits kept after closing');

  console.log('errors', JSON.stringify(errors));
  assert.deepEqual(errors, []);
  await ctx.close();
  if (demo) {
    const v = fs.readdirSync('e2e/video-tmp').map((f) => path.join('e2e/video-tmp', f))[0];
    fs.copyFileSync(v, 'e2e/voice-editor-demo.webm');
    fs.rmSync('e2e/video-tmp', { recursive: true });
  }
  console.log('VOICE EDITOR OK');
  await browser.close();
})().catch((e) => {
  console.error(e);
  process.exit(1);
});
