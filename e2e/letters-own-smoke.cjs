/**
 * Letter videos, "Add your own": idea → prompt → answer of an AI chat (fixtures/letter-answers) →
 * a new picture that plays, keeps its place after a reload, and travels in the saved file.
 * PHONE=1 runs it on a phone. SHOTS=dir saves screenshots.
 */
const { chromium, devices } = require('playwright');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const BASE = process.env.BASE_URL || 'http://localhost:4173';
const SHOTS = process.env.SHOTS || '';
const answer = (name) => fs.readFileSync(path.join(__dirname, 'fixtures/letter-answers', `${name}.txt`), 'utf8');

(async () => {
  const browser = await chromium.launch();
  const ctx = await browser.newContext({ ...(process.env.PHONE ? devices['Pixel 7'] : { viewport: { width: 1366, height: 768 } }), acceptDownloads: true });
  await ctx.grantPermissions(['clipboard-read', 'clipboard-write'], { origin: BASE });
  const page = await ctx.newPage();
  const errors = [];
  page.on('pageerror', (e) => errors.push(String(e)));
  const shot = (n) => SHOTS && page.screenshot({ path: path.join(SHOTS, `${n}.png`) });
  const lv = page.getByTestId('letters-studio');
  const items = page.getByTestId('letters-item');
  const openStudio = async () => {
    await page.click('[aria-label^="Letter videos"]');
    await page.waitForSelector('[data-testid=letters-canvas]');
    await page.waitForTimeout(400);
  };
  const seek = (t) =>
    page.locator('.lv-play input').evaluate((el, t) => {
      Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value').set.call(el, t);
      el.dispatchEvent(new Event('input', { bubbles: true }));
    }, t);

  await page.goto(BASE);
  await page.waitForSelector('.workspace');
  await openStudio();
  const box = page.getByTestId('letters-own-box');
  const add = async (name, { letter, word, how, lang, steps }) => {
    await page.getByTestId('letters-own').click();
    if (letter) {
      await box.getByText('Number or letter', { exact: true }).click();
      await page.getByTestId('own-letter').fill(letter);
      // Numbers stay inside, letters bend, without choosing.
      assert.equal(await box.locator('.field.select', { hasText: 'How' }).locator('select').inputValue(), how);
    } else await box.getByRole('button', { name: steps ? 'Step by step' : /Shapes/ }).click();
    await page.getByTestId('own-word').fill(word);
    await box.locator('.field.select', { hasText: 'Talks in' }).locator('select').selectOption(lang);
    await page.getByTestId('own-copy').click();
    await box.getByText('Copied ✓').waitFor();
    const prompt = await page.evaluate(() => navigator.clipboard.readText());
    assert.ok(prompt.includes(word), 'the prompt has the idea');
    // Pasting the prompt back by mistake is noticed.
    await box.getByRole('button', { name: 'Paste', exact: true }).click();
    await box.getByText('This is the prompt, not the answer').waitFor();
    // The AI chat's answer comes back by the clipboard.
    await page.evaluate((t) => navigator.clipboard.writeText(t), answer(name));
    await box.getByRole('button', { name: 'Paste', exact: true }).click();
    await page.getByTestId('own-result').waitFor();
    await page.getByTestId('own-result').scrollIntoViewIfNeeded();
    await shot(`own-${name}`);
    const before = await items.count();
    await page.getByTestId('own-add').click();
    assert.equal(await items.count(), before + 1);
    assert.match(await items.last().textContent(), new RegExp(word));
    // It is shown at once.
    await page.waitForFunction(() => Number(document.querySelector('.lv-play input').value) > 5);
  };

  // A wrong paste says what to do.
  await page.getByTestId('letters-own').click();
  await page.getByTestId('own-answer').fill('Sorry, I cannot draw that.');
  await box.getByText('This is not the full answer').waitFor();
  await box.getByLabel('Close this box').click();

  // Only my own pictures in this video.
  while (await items.count()) await items.first().getByLabel('Remove from the list').click();
  await add('snake', { letter: '3', word: 'साँप', how: 'stay', lang: 'hi' });
  await add('pigeon', { letter: 'क', word: 'कबूतर', how: 'bend', lang: 'hi' });
  await add('rocket', { word: 'रॉकेट', lang: 'hi' });
  await add('ball', { letter: 'B', word: 'Ball', how: 'bend', lang: 'en' });
  await add('snowman-steps', { word: 'Snowman', lang: 'en', steps: true });
  assert.equal(await page.getByTestId('letters-line-step5').locator('textarea').inputValue(), 'Last, two round buttons.');
  assert.match(await page.getByTestId('letters-voices').textContent(), /need a voice/);
  await shot('own-list');
  await seek(await page.locator('.lv-play input').getAttribute('max'));
  await page.waitForTimeout(200);
  await shot('own-last-page');

  // The file has the pictures inside.
  const [saved] = await Promise.all([page.waitForEvent('download'), lv.getByLabel(/^Save file/).click()]);
  assert.equal(JSON.parse(fs.readFileSync(await saved.path(), 'utf8')).own.length, 5);

  // All is there after a reload, also in the other videos' list.
  await page.waitForTimeout(900);
  await page.reload();
  await page.waitForSelector('.workspace');
  await openStudio();
  await page.waitForFunction(() => document.querySelectorAll('[data-testid=letters-item]').length === 5);
  await lv.getByRole('tab', { name: 'Shapes' }).click();
  await page.waitForFunction(() => document.querySelectorAll('[data-testid=letters-item]').length === 2);
  assert.equal(await page.getByTestId('letters-add').locator('optgroup[label="My pictures"] option').count(), 5);
  await page.getByTestId('letters-add').selectOption({ label: '3 · साँप' });
  assert.equal(await items.count(), 3);

  // Off my list: videos that use it keep it.
  await page.getByTestId('letters-own').click();
  await box.getByText('My pictures (5)').click();
  await box.getByLabel('Take साँप off my list').click();
  await box.getByText('My pictures (4)').waitFor();
  await box.getByLabel('Close this box').click();
  assert.equal(await items.count(), 3);

  assert.deepEqual(errors, []);
  await browser.close();
  console.log(`letters-own-smoke OK${process.env.PHONE ? ' (phone)' : ''}`);
})().catch((e) => {
  console.error(e);
  process.exit(1);
});
