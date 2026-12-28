/**
 * Letter videos: open the studio, pick and reorder pictures, change a word, a voice, a colour
 * and the settings, undo, play with sound, export a short video, save and open a file, and find
 * everything again after a reload. The page behind it must stay as it was.
 * PHONE=1 runs it on a phone. SHOTS=dir saves screenshots, OUT=file keeps the video.
 */
const { chromium, devices } = require('playwright');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const BASE = process.env.BASE_URL || 'http://localhost:4173';
const SHOTS = process.env.SHOTS || '';
const VOICE = path.join(__dirname, '../public/sounds/voice/hi/hello.mp3');

(async () => {
  const browser = await chromium.launch({ args: ['--autoplay-policy=no-user-gesture-required'] });
  const ctx = await browser.newContext({ ...(process.env.PHONE ? devices['Pixel 7'] : { viewport: { width: 1366, height: 768 } }), acceptDownloads: true });
  const page = await ctx.newPage();
  const errors = [];
  page.on('pageerror', (e) => errors.push(String(e)));
  const shot = (n) => SHOTS && page.screenshot({ path: path.join(SHOTS, `${n}.png`) });
  const openStudio = async () => {
    await page.click('[aria-label^="Letter videos"]');
    await page.waitForSelector('[data-testid=letters-canvas]');
    await page.waitForTimeout(400);
  };
  const items = page.getByTestId('letters-item');
  const length = () => page.getByTestId('letters-length').textContent();
  const tab = (name) => page.locator('.lv-side').getByRole('tab', { name }).click();
  const lv = page.getByTestId('letters-studio');
  const pixels = () => page.getByTestId('letters-canvas').evaluate((c) => c.toDataURL('image/jpeg', 0.5));

  await page.goto(BASE);
  await page.waitForSelector('.workspace');
  const before = await page.evaluate(() => JSON.stringify(window.prodraw.documentStore.getState().doc));
  await openStudio();
  assert.equal(await items.count(), 10);
  const full = await length();
  await shot('1-open');

  // Only the duck stays, and it comes before the pencil.
  await items.nth(1).getByLabel('Earlier').click();
  assert.match(await items.nth(0).textContent(), /बत्तख/);
  for (let i = 1; i < 10; i++) await items.nth(i).locator('input[type=checkbox]').uncheck();
  assert.notEqual(await length(), full);

  // A new word goes into the lines, which then ask for a voice.
  await items.nth(0).locator('.lv-item-main').click();
  assert.equal(await page.getByTestId('letters-voices').count(), 0);
  await page.getByTestId('letters-word').fill('हंस');
  await page.getByTestId('letters-word').press('Enter');
  const talk = page.getByTestId('letters-line-talk');
  assert.match(await talk.locator('textarea').inputValue(), /हंस/);
  assert.match(await page.getByTestId('letters-voices').textContent(), /need/);
  // My own voice from a file.
  const quiet = await page.getByTestId('letters-voices').textContent();
  await talk.locator('input[type=file]').setInputFiles(VOICE);
  await talk.getByText('My voice').waitFor();
  assert.notEqual(await page.getByTestId('letters-voices').textContent(), quiet);

  // A tap on the body gives it a new colour; undo brings the old one back.
  const yellow = await pixels();
  await page.getByTestId('letters-pick').click({ position: { x: 120, y: 170 } });
  await lv.locator('.field.color input[type=text]').fill('#ff66cc');
  await lv.locator('.field.color input[type=text]').press('Enter');
  await page.waitForTimeout(200);
  const pink = await pixels();
  assert.notEqual(pink, yellow);
  await shot('2-colour');
  await lv.getByLabel('Undo').click();
  await page.waitForTimeout(200);
  assert.equal(await pixels(), yellow);

  // Whole video: no first or last page, faster.
  await tab('Whole video');
  await page.getByTestId('letters-firstPage').uncheck();
  await page.getByTestId('letters-lastPage').uncheck();
  const slow = await length();
  await lv.locator('.field.slider', { hasText: 'Drawing speed' }).locator('input').fill('200');
  assert.ok((await length()) < slow, 'faster drawing is a shorter video');
  await shot('3-video');

  // Plays with sound.
  await page.getByTestId('letters-play-one').click();
  await lv.getByLabel('Pause (Space)').waitFor();
  // It jumps to the start of this picture once the sounds are loaded.
  await page.waitForFunction(() => Number(document.querySelector('.lv-play input').value) < 1);
  const a = Number(await lv.getByRole('slider', { name: 'Time' }).inputValue());
  await page.waitForTimeout(1500);
  const b = Number(await lv.getByRole('slider', { name: 'Time' }).inputValue());
  assert.ok(b > a + 0.5, `it moves (${a} → ${b})`);
  await lv.getByLabel('Pause (Space)').click();

  // Makes a file with sound.
  await tab('Export');
  await lv.locator('.field.select', { hasText: 'Size' }).locator('select').selectOption('720');
  const [dl] = await Promise.all([page.waitForEvent('download', { timeout: 180000 }), page.getByTestId('letters-export').click()]);
  const file = await dl.path();
  assert.match(dl.suggestedFilename(), /^1-to-10\.(mp4|webm)$/);
  assert.ok(fs.statSync(file).size > 200000);
  const size = await page.evaluate(async (b64) => {
    const v = document.createElement('video');
    v.src = b64;
    await new Promise((res, rej) => ((v.onloadedmetadata = res), (v.onerror = rej)));
    const buf = await new AudioContext().decodeAudioData(await (await fetch(b64)).arrayBuffer());
    return { w: v.videoWidth, h: v.videoHeight, t: v.duration, loud: buf.getChannelData(0).reduce((m, x) => Math.max(m, Math.abs(x)), 0) };
  }, `data:video/webm;base64,${fs.readFileSync(file).toString('base64')}`);
  assert.deepEqual([size.w, size.h], [720, 1280]);
  assert.ok(size.loud > 0.1 && size.loud <= 1.1, `sound is there (${size.loud})`);
  if (process.env.OUT) fs.copyFileSync(file, process.env.OUT);

  // Save to a file, start again, open the file.
  const [saved] = await Promise.all([page.waitForEvent('download'), lv.getByLabel(/^Save file/).click()]);
  const json = await saved.path();
  const mine = await length();
  await lv.getByText('Start again').click();
  assert.equal(await length(), full);
  await lv.locator('.lv-head input[type=file]').setInputFiles({ name: 'mine.json', mimeType: 'application/json', buffer: fs.readFileSync(json) });
  await page.waitForFunction((t) => document.querySelector('[data-testid=letters-length]').textContent === t, mine);
  assert.match(await items.nth(0).textContent(), /हंस/);

  // Another set has its own settings, and both are still there after a reload.
  await lv.getByRole('tab', { name: 'Shapes' }).click();
  await page.waitForFunction(() => document.querySelectorAll('[data-testid=letters-item]').length === 2);
  await page.getByTestId('letters-add').selectOption('apple');
  assert.equal(await items.count(), 3);
  await page.waitForTimeout(900);
  await page.reload();
  await page.waitForSelector('.workspace');
  await openStudio();
  await page.waitForFunction((t) => document.querySelector('[data-testid=letters-length]').textContent === t, mine);
  await lv.getByRole('tab', { name: 'Shapes' }).click();
  await page.waitForFunction(() => document.querySelectorAll('[data-testid=letters-item]').length === 3);
  await page.getByTestId('letters-help').click();
  await shot('4-help');

  await lv.getByLabel(/^Close/).click();
  assert.equal(await lv.count(), 0);
  const after = await page.evaluate(() => JSON.stringify(window.prodraw.documentStore.getState().doc.objects));
  assert.equal(after, JSON.stringify(JSON.parse(before).objects), 'the page behind did not change');
  assert.deepEqual(errors, []);
  await browser.close();
  console.log(`letters-smoke OK${process.env.PHONE ? ' (phone)' : ''}`);
})().catch((e) => {
  console.error(e);
  process.exit(1);
});
