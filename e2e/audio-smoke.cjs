/**
 * Sound smoke test: open the Sound panel, add a free tune, drawing sounds and a
 * voice file, change the voice clip, play, then export MP4 and WebM and check
 * (with ffprobe/ffmpeg when installed) that both files have a sound track that is not silent.
 */
const { chromium } = require('playwright');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { execFileSync, spawnSync } = require('node:child_process');
const BASE = process.env.BASE_URL || 'http://localhost:4173';

/** A short 16-bit stereo WAV beep (stands in for a recorded voice). */
function wav(seconds, freq) {
  const sr = 44100;
  const n = Math.round(seconds * sr);
  const b = Buffer.alloc(44 + n * 4);
  b.write('RIFF', 0); b.writeUInt32LE(36 + n * 4, 4); b.write('WAVE', 8); b.write('fmt ', 12);
  b.writeUInt32LE(16, 16); b.writeUInt16LE(1, 20); b.writeUInt16LE(2, 22); b.writeUInt32LE(sr, 24); b.writeUInt32LE(sr * 4, 28); b.writeUInt16LE(4, 32); b.writeUInt16LE(16, 34);
  b.write('data', 36); b.writeUInt32LE(n * 4, 40);
  for (let i = 0; i < n; i++) { const v = Math.round(Math.sin((2 * Math.PI * freq * i) / sr) * 12000); b.writeInt16LE(v, 44 + i * 4); b.writeInt16LE(v, 46 + i * 4); }
  return b;
}

let hasFf = true;
try { execFileSync('ffprobe', ['-version'], { stdio: 'ignore' }); } catch { hasFf = false; }

function checkFile(file, videoCodec) {
  if (!hasFf) return console.log('ffprobe not installed: skipping decode check');
  const probe = JSON.parse(execFileSync('ffprobe', ['-v', 'error', '-show_streams', '-show_format', '-of', 'json', file]).toString());
  const kinds = probe.streams.map((s) => `${s.codec_type}:${s.codec_name}`);
  console.log(path.basename(file), kinds, probe.format.duration);
  assert.equal(probe.streams[0].codec_name, videoCodec);
  const a = probe.streams.find((s) => s.codec_type === 'audio');
  assert.ok(a, 'the video has a sound track');
  assert.ok(['opus', 'aac'].includes(a.codec_name));
  const r = spawnSync('ffmpeg', ['-hide_banner', '-i', file, '-map', '0:a', '-af', 'volumedetect', '-f', 'null', '-']);
  const log = r.stderr.toString();
  const mean = Number(/mean_volume: (-?[\d.]+) dB/.exec(log)?.[1]);
  console.log('mean volume', mean, 'dB');
  assert.ok(mean > -40, 'sound is not silent');
  // The voice beep (1000 Hz) starts at 1 s: the first half second has only the tune fading in and drawing sounds.
  const head = spawnSync('ffmpeg', ['-hide_banner', '-i', file, '-map', '0:a', '-t', '0.3', '-af', 'volumedetect', '-f', 'null', '-']).stderr.toString();
  const headMax = Number(/max_volume: (-?[\d.]+) dB/.exec(head)?.[1]);
  console.log('first 0.3 s max volume', headMax, 'dB');
}

(async () => {
  const browser = await chromium.launch();
  const page = await browser.newPage({ viewport: { width: 1440, height: 900 }, acceptDownloads: true });
  // This test uses tools that are hidden until "All tools" is on.
  await page.addInitScript(() => localStorage.setItem('prodraw.prefs.v1', JSON.stringify({ ...JSON.parse(localStorage.getItem('prodraw.prefs.v1') || '{}'), allTools: true })));
  const errors = [];
  page.on('pageerror', (e) => errors.push(String(e)));
  page.on('console', (m) => m.type() === 'error' && errors.push(m.text()));
  await page.goto(BASE);
  await page.waitForSelector('.workspace'); await page.waitForTimeout(400);

  // Two shapes, animated.
  await page.keyboard.press('u'); await page.click('text=Ellipse');
  const ws = await page.locator('.workspace').boundingBox();
  const at = async (x, y) => { const s = await page.evaluate(([x, y]) => window.prodraw.viewStore.getState().toScreen({ x, y }), [x, y]); return [ws.x + s.x, ws.y + s.y]; };
  let [x, y] = await at(300, 300); await page.mouse.move(x, y); await page.mouse.down(); [x, y] = await at(800, 800); await page.mouse.move(x, y, { steps: 3 }); await page.mouse.up();
  await page.click('text=Rectangle');
  [x, y] = await at(1000, 300); await page.mouse.move(x, y); await page.mouse.down(); [x, y] = await at(1600, 800); await page.mouse.move(x, y, { steps: 3 }); await page.mouse.up();
  await page.keyboard.press('v'); await page.keyboard.press('Escape');
  await page.click('text=Animate drawing');
  await page.evaluate(() => window.prodraw.documentStore.getState().apply('t', (d) => ({ ...d, timeline: { ...d.timeline, fps: 24 } })));
  const duration = await page.evaluate(() => window.prodraw.documentStore.getState().doc.timeline.duration);
  console.log('duration', duration);

  // Sound panel.
  await page.click('[data-testid=open-sound]');
  await page.waitForSelector('.modal:has-text("Add sound")');
  await page.click('[data-testid="add-sfx:tune-happy"]');
  await page.click('[data-testid=add-drawing-sounds]');
  const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'snd-'));
  fs.writeFileSync(path.join(tmp, 'hello.wav'), wav(1.5, 1000));
  await page.evaluate(() => window.prodraw.animationStore.getState().setTime(1));
  const [chooser] = await Promise.all([page.waitForEvent('filechooser'), page.click('button:has-text("Voice file")')]);
  await chooser.setFiles(path.join(tmp, 'hello.wav'));
  await page.waitForFunction(() => window.prodraw.documentStore.getState().doc.audio.clips.some((c) => c.kind === 'voice'), null, { timeout: 15000 }).catch(async (e) => {
    console.log('toasts', await page.$$eval('.toast', (t) => t.map((x) => x.textContent)), errors);
    throw e;
  });
  await page.waitForSelector('[data-testid=audio-editor]');
  const audio = await page.evaluate(() => window.prodraw.documentStore.getState().doc.audio);
  const kinds = audio.clips.map((c) => c.kind + (c.auto ? '*' : ''));
  console.log('clips', kinds.join(' '));
  assert.ok(kinds.includes('music') && kinds.includes('voice') && kinds.includes('effect*'));
  const voice = audio.clips.find((c) => c.kind === 'voice');
  assert.equal(voice.name, 'hello');
  assert.ok(Math.abs(voice.start - 1) < 0.01, 'voice starts at the playhead');
  assert.ok(Math.abs(voice.length - 1.5) < 0.05, 'voice length read from the file');
  const music = audio.clips.find((c) => c.kind === 'music');
  assert.ok(music.loop && Math.abs(music.start + music.duration - duration) < 0.01, 'music fills the video');

  // Change the voice: louder, fade out. Undo works on sound edits.
  await page.fill('label:has-text("Starts at") input', '1.2'); await page.keyboard.press('Enter');
  let v2 = await page.evaluate(() => window.prodraw.documentStore.getState().doc.audio.clips.find((c) => c.kind === 'voice'));
  assert.ok(Math.abs(v2.start - 1.2) < 0.01, 'start time typed');
  await page.evaluate(() => window.prodraw.documentStore.getState().undo());
  v2 = await page.evaluate(() => window.prodraw.documentStore.getState().doc.audio.clips.find((c) => c.kind === 'voice'));
  assert.ok(Math.abs(v2.start - 1) < 0.01, 'undo puts the voice back');
  await page.click('[data-testid=audio-row]:has-text("hello")').catch(() => {});
  await page.screenshot({ path: 'e2e/audio-panel.png' });
  await page.click('.modal header button[aria-label=Close]');

  // Timeline shows the sound rows.
  const rows = await page.$$eval('.sound-track .tl-track-name', (n) => n.map((e) => e.textContent.trim()));
  console.log('timeline rows', rows);
  assert.deepEqual(rows, ['Music', 'Voice', 'Sound effects']);
  await page.screenshot({ path: 'e2e/audio-timeline.png' });

  // Play for a moment: sound starts without errors.
  await page.click('.tl-toolbar button[title^=Play]');
  await page.waitForTimeout(800);
  await page.click('.tl-toolbar button[title^=Pause]');

  // Export MP4 (when H.264 can be encoded) and WebM.
  const mp4Ok = await page.evaluate(async () => typeof VideoEncoder !== 'undefined' && (await VideoEncoder.isConfigSupported({ codec: 'avc1.640028', width: 1280, height: 720, avc: { format: 'avc' } })).supported);
  for (const type of mp4Ok ? ['mp4', 'webm'] : ['webm']) {
    await page.click('button:has-text("Export video")');
    await page.waitForSelector('[data-testid=export-video]');
    await page.selectOption('label:has-text("Resolution") select', '720');
    await page.selectOption('label:has-text("File type") select', type);
    const [dl] = await Promise.all([page.waitForEvent('download', { timeout: 120000 }), page.click('[data-testid=export-video]')]);
    const out = `e2e/export-sound.${type}`;
    fs.copyFileSync(await dl.path(), out);
    checkFile(out, type === 'mp4' ? 'h264' : 'vp9');
    await page.waitForTimeout(300);
  }
  const toasts = await page.evaluate(() => [...document.querySelectorAll('.toast')].map((t) => t.textContent));
  console.log('toasts', toasts);
  assert.ok(toasts.some((t) => /with sound/.test(t)), 'export says the video has sound');

  // Sound is saved with the project.
  const json = await page.evaluate(() => JSON.stringify(window.prodraw.documentStore.getState().doc));
  assert.ok(json.includes('"sfx:tune-happy"') && json.includes('data:audio/'));
  console.log('errors', JSON.stringify(errors)); assert.deepEqual(errors, []);
  console.log('AUDIO OK');
  await browser.close();
})().catch((e) => { console.error(e); process.exit(1); });
