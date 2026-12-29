/**
 * Letter videos, one voice file for all: copy the lines, pick one sound file, the app finds
 * every line and puts it in its place; move a line's start, switch it off and on, and find it
 * again after a reload. The "voice" is beeps as long as each line's words, with pauses.
 * PHONE=1 runs it on a phone. SHOTS=dir saves screenshots. VOICE_FILE=x uses a real voice.
 */
const { chromium, devices } = require('playwright');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const BASE = process.env.BASE_URL || 'http://localhost:4173';
const RATE = 16000;

/** A WAV that "says" the lines, and when each one starts. */
function sayLines(lines) {
  const starts = [];
  const talk = [];
  let t = 0.4;
  for (const line of lines) {
    starts.push(t);
    const long = 0.3 + 0.06 * line.length;
    talk.push([t, t + long]);
    t += long + 0.9;
  }
  const n = Math.round(t * RATE);
  const buf = Buffer.alloc(44 + n * 2);
  buf.write('RIFF', 0);
  buf.writeUInt32LE(36 + n * 2, 4);
  buf.write('WAVEfmt ', 8);
  buf.writeUInt32LE(16, 16);
  buf.writeUInt16LE(1, 20);
  buf.writeUInt16LE(1, 22);
  buf.writeUInt32LE(RATE, 24);
  buf.writeUInt32LE(RATE * 2, 28);
  buf.writeUInt16LE(2, 32);
  buf.writeUInt16LE(16, 34);
  buf.write('data', 36);
  buf.writeUInt32LE(n * 2, 40);
  for (const [a, b] of talk) for (let i = Math.round(a * RATE); i < Math.round(b * RATE); i++) buf.writeInt16LE(Math.round(Math.sin(i * 0.15) * 12000), 44 + i * 2);
  return { buffer: buf, starts };
}

(async () => {
  const browser = await chromium.launch({ args: ['--autoplay-policy=no-user-gesture-required'] });
  const ctx = await browser.newContext(process.env.PHONE ? devices['Pixel 7'] : { viewport: { width: 1366, height: 768 } });
  await ctx.grantPermissions(['clipboard-read', 'clipboard-write'], { origin: BASE });
  const page = await ctx.newPage();
  const errors = [];
  page.on('pageerror', (e) => errors.push(String(e)));
  const shot = (n) => process.env.SHOTS && page.screenshot({ path: path.join(process.env.SHOTS, `${n}.png`) });
  const openPanel = async () => {
    await page.click('[aria-label^="Letter videos"]');
    await page.waitForSelector('[data-testid=letters-canvas]');
    await page.locator('.lv-head').getByRole('tab', { name: 'क to ठ' }).click();
    await page.locator('.lv-side').getByRole('tab', { name: 'Whole video' }).click();
    const panel = page.getByTestId('voice-file');
    if (!(await panel.evaluate((e) => e.open))) await panel.locator('summary').click();
    return panel;
  };
  await page.goto(BASE);
  await page.waitForSelector('.workspace');
  const panel = await openPanel();
  const length = () => page.getByTestId('letters-length').textContent();
  const ready = await length();

  await page.click('[data-testid=copy-steps]');
  const lines = (await page.evaluate(() => navigator.clipboard.readText())).split('\n').filter(Boolean);
  assert.equal(lines.length, 25, 'first page, 10 letters twice, ङ, ञ, last page, goodbye');
  assert.equal(lines[2], 'क से कबूतर!');

  const voice = sayLines(lines);
  const real = process.env.VOICE_FILE;
  await page.setInputFiles('[data-testid=voice-file-input]', real ? { name: path.basename(real), mimeType: 'audio/mpeg', buffer: fs.readFileSync(real) } : { name: 'story.wav', mimeType: 'audio/wav', buffer: voice.buffer });
  const editor = page.getByTestId('voice-editor');
  await editor.waitFor();
  const marks = async () => (await editor.getAttribute('data-marks')).split(',').map(Number);
  await page.waitForFunction(() => document.querySelector('[data-testid=voice-editor]')?.dataset.marks);
  const found = await marks();
  assert.equal(found.length, lines.length);
  if (!real) found.forEach((t, i) => assert.ok(Math.abs(t - voice.starts[i]) < 0.12, `line ${i + 1} starts at ${voice.starts[i]}, found ${t}`));

  // Drag the second line's start a little.
  const wave = page.getByTestId('voice-wave');
  await wave.scrollIntoViewIfNeeded();
  await shot('1-lines-found');
  const box = await wave.boundingBox();
  const x = box.x + (found[1] / Number(await editor.getAttribute('data-length'))) * box.width + 1;
  await page.mouse.move(x, box.y + 8);
  await page.mouse.down();
  await page.mouse.move(x + 8, box.y + 8, { steps: 4 });
  await page.mouse.up();
  assert.ok((await marks())[1] > found[1] + 0.2, 'the mark moved');
  await page.click('[data-testid=voice-undo]');
  assert.deepEqual(await marks(), found);

  await page.click('[data-testid=voice-file-use]');
  await page.getByTestId('voice-file-on').waitFor({ timeout: 30000 });
  assert.match(await panel.locator('summary').textContent(), /on 25 lines/);
  const mine = await length();
  assert.notEqual(mine, ready, 'the video follows the new voice');
  await panel.scrollIntoViewIfNeeded();
  await shot('2-on');
  const status = page.getByTestId('letters-line-intro');
  assert.match(await status.textContent(), /My voice file/);

  await page.click('[data-testid=voice-file-on]');
  assert.equal(await length(), ready, 'off: the ready voices again');
  assert.match(await status.textContent(), /Voice ready/);
  await page.click('[data-testid=voice-file-on]');
  assert.equal(await length(), mine);

  // Another set has no voice file, and the first one keeps its own, also after a reload.
  await page.locator('.lv-head').getByRole('tab', { name: 'अ to अः' }).click();
  await page.waitForTimeout(300);
  assert.equal(await page.getByTestId('voice-file-on').count(), 0);
  await page.waitForTimeout(900);
  await page.reload();
  await page.waitForSelector('.workspace');
  await openPanel();
  assert.equal(await page.getByTestId('voice-file-on').isChecked(), true);
  assert.equal(await length(), mine);

  await page.click('[data-testid=voice-file-clear]');
  assert.equal(await page.getByTestId('voice-file-on').count(), 0);
  assert.equal(await length(), ready);
  assert.deepEqual(errors, []);
  console.log('letters-voice-file-smoke OK', process.env.PHONE ? '(phone)' : '');
  await browser.close();
})().catch((e) => {
  console.error(e);
  process.exit(1);
});
