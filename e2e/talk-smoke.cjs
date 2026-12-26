/**
 * Talking picture (phone): trace a picture, copy the story prompt, save the numbered
 * picture, paste an AI answer, and check the face, the lines, the feelings, the
 * moves in the video and "Stop talking". SHOTS=dir saves screenshots.
 */
const { chromium, devices } = require('playwright');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const BASE = process.env.BASE_URL || 'http://localhost:4173';
const SHOTS = process.env.SHOTS || '';
(async () => {
  const browser = await chromium.launch();
  const ctx = await browser.newContext({ ...devices['Pixel 7'], acceptDownloads: true });
  await ctx.grantPermissions(['clipboard-read', 'clipboard-write'], { origin: BASE });
  const page = await ctx.newPage();
  const errors = [];
  page.on('pageerror', (e) => errors.push(String(e)));
  await page.goto(BASE);
  await page.waitForSelector('.app.mobile .workspace');
  await page.waitForTimeout(400);
  const doc = () => page.evaluate(() => window.prodraw.documentStore.getState().doc);

  // Nothing to talk about yet.
  await page.getByTestId('open-talk').click();
  await page.waitForSelector('text=First trace a picture');
  await page.click('.modal footer .btn.primary');

  await page.setInputFiles('[data-testid=import-image]', { name: 'house.svg', mimeType: 'image/svg+xml', buffer: fs.readFileSync(path.join(__dirname, 'fixtures/cartoon-house.svg')) });
  await page.waitForTimeout(800);
  await page.evaluate(() => window.prodraw.uiStore.getState().openDialog('trace'));
  await page.waitForFunction(() => /Create [1-9]/.test(document.querySelector('.modal footer .btn.primary')?.textContent || ''), null, { timeout: 30000 });
  await page.click('.modal footer .btn.primary');
  await page.waitForTimeout(500);

  await page.getByTestId('open-talk').click();
  await page.getByTestId('talk-what').fill('house');
  const [dl] = await Promise.all([page.waitForEvent('download'), page.getByTestId('talk-picture').click()]);
  assert.equal(dl.suggestedFilename(), 'house-numbers.png');
  assert.ok(fs.statSync(await dl.path()).size > 20000, 'numbered picture has something on it');
  await page.getByTestId('talk-copy').click();
  await page.waitForTimeout(300);
  const prompt = await page.evaluate(() => navigator.clipboard.readText());
  assert.ok(prompt.includes('THE PICTURE: house'), 'prompt names the picture');
  const n = (await doc()).story.talk.steps.length;
  assert.ok(n >= 2 && n <= 12, `a few steps (${n})`);
  assert.ok(prompt.includes(`Step ${n}: `), 'prompt lists the steps');
  assert.ok(prompt.includes('WRONG COLOUR') && prompt.includes('surprise'), 'prompt asks for moves and the joke');
  if (SHOTS) await page.screenshot({ path: `${SHOTS}/phone-talk-story.png` });

  await page.getByTestId('talk-answer').fill('I cannot see it');
  await page.getByTestId('talk-use').click();
  await page.waitForSelector('text=No talking lines found');
  const feel = ['scared', 'happy', 'angry', 'ticklish'];
  const rows = Array.from({ length: n }, (_, i) => `${i + 1} | part | ${feel[i % 4]} | jump | Line number ${i + 1}!`);
  await page.getByTestId('talk-answer').fill(`EYES: 42,55 and 58,55\nEYE SIZE: 9\nMOUTH: 50,68\nMOUTH SIZE: 12\n${rows.join('\n')}\nWRONG COLOUR: ${n} | red | I am not red!\nPEN START: Let us draw!\n${rows.map((_, i) => `PEN: ${i + 1} | Answer ${i + 1}!`).join('\n')}\nPEN WRONG: Oh, sorry!`);
  await page.getByTestId('talk-use').click();
  await page.waitForSelector('[data-testid=story-row]');
  await page.waitForTimeout(300);
  let d = await doc();
  assert.equal(Object.values(d.objects).filter((o) => o.sticker?.appear === 'talk').length, 3, 'two eyes and a mouth');
  const count = await page.getByTestId('story-row').count();
  assert.equal(count, Object.keys(d.story.lines).length, 'every line is in the list');
  if (SHOTS) await page.screenshot({ path: `${SHOTS}/phone-talk-lines.png` });

  // The face: drag the mouth, and make the eyes smaller.
  const part = (x, v) => Object.values(x.objects).find((o) => o.sticker?.variant === v).transform;
  await page.getByTestId('sticker-editor').scrollIntoViewIfNeeded();
  const m = await page.locator('[data-part=talk-mouth] circle').boundingBox();
  await page.mouse.move(m.x + m.width / 2, m.y + m.height / 2);
  await page.mouse.down();
  const page2doc = (await doc()).canvas.width / (await page.locator('.sticker-editor > svg').boundingBox()).width;
  await page.mouse.move(m.x + m.width / 2 + 10, m.y + m.height / 2 + 5, { steps: 3 });
  await page.mouse.up();
  await page.getByTestId('face-eyes').locator('input').focus();
  await page.keyboard.press('ArrowLeft');
  const moved = await doc();
  assert.ok(Math.abs(part(moved, 'talk-mouth').x - part(d, 'talk-mouth').x - 10 * page2doc) < page2doc * 1.5, 'the mouth follows the finger');
  assert.ok(part(moved, 'talk-left').scaleX < part(d, 'talk-left').scaleX, 'left eye smaller');
  assert.equal(part(moved, 'talk-left').scaleX, part(moved, 'talk-right').scaleX, 'both eyes the same');
  if (SHOTS) await page.screenshot({ path: `${SHOTS}/phone-talk-face.png` });

  // Another feeling for the first line.
  assert.equal(await page.getByTestId('story-text').first().inputValue(), 'Let us draw!', 'the pen starts');
  const lineRow = page.locator('[data-testid=story-row]:not(.pen)').first();
  const firstLine = await lineRow.getByTestId('story-text').inputValue();
  assert.notEqual(firstLine, 'Line number 1!', 'the part with the face is drawn first, not the grass');
  await lineRow.locator('select').first().selectOption('angry');
  d = await doc();
  assert.ok(Object.values(d.story.lines).some((l) => l.text === firstLine && l.feel === 'angry'), 'feeling changed');

  // The same picture on the page and in the video: it leans while it talks, and stands still while it is drawn.
  const say = await page.evaluate(() => {
    const p = window.prodraw;
    const x = p.documentStore.getState().doc;
    const all = Object.values(x.layers).filter((l) => l.drawAnim).flatMap((l) => p.drawAnim.drawSchedule(x, l).items);
    const first = all.filter((i) => i.say).sort((a, b) => a.say.start - b.say.start)[0];
    return { ...first.say, faceAt: first.faceAt, reply: (first.reply.start + first.reply.end) / 2 };
  });
  await page.getByTestId('talk-play').click();
  const at = async (t) => {
    await page.evaluate((v) => {
      const a = window.prodraw.animationStore.getState();
      a.setPlaying?.(false);
      a.setTime(v);
    }, t);
    await page.waitForTimeout(150);
    return page.evaluate(() => ({ moved: !!document.querySelector('[data-draw-anim] [data-move]'), face: document.querySelectorAll('[data-sticker]').length }));
  };
  await page.keyboard.press('Space');
  assert.deepEqual(await at(say.faceAt - 0.3), { moved: false, face: 0 });
  assert.deepEqual(await at((say.start + say.end) / 2), { moved: true, face: 3 });
  if (SHOTS) await page.screenshot({ path: `${SHOTS}/phone-talk-page.png` });

  // The pen pops up and answers, and the picture stands still.
  assert.equal((await at(say.reply)).moved, false);
  assert.equal(await page.locator('[data-pen-talk]').count(), 1, 'the pen answers');
  if (SHOTS) await page.screenshot({ path: `${SHOTS}/phone-talk-pen.png` });

  // The wrong-colour joke: silly paint while the picture says no.
  const no = await page.evaluate(() => {
    const p = window.prodraw;
    const x = p.documentStore.getState().doc;
    const it = Object.values(x.layers).filter((l) => l.drawAnim).flatMap((l) => p.drawAnim.drawSchedule(x, l).items).find((i) => i.jokeSay);
    return it && { at: (it.jokeSay.start + it.jokeSay.end) / 2, id: it.objectId, line: x.story.lines[`${it.objectId}:joke`].text };
  });
  assert.equal(no?.line, 'I am not red!');
  await at(no.at);
  assert.equal(await page.locator(`[id="silly-${no.id}"]`).count(), 1, 'the wrong colour is on');
  if (SHOTS) await page.screenshot({ path: `${SHOTS}/phone-talk-joke.png` });
  await page.evaluate(() => window.prodraw.animationStore.getState().setTime(0));
  await page.getByTestId('open-talk').click();
  assert.ok(await page.getByTestId('talk-joke').isChecked());
  await page.getByTestId('talk-joke').click();
  assert.equal(await page.getByTestId('story-row').filter({ hasText: 'Wrong colour' }).count(), 0, 'joke off');
  await page.getByTestId('talk-pen').click();
  assert.equal(await page.locator('[data-testid=story-row].pen').count(), 0, 'pen quiet');
  await page.getByTestId('talk-answer-add').count().then((c) => assert.equal(c, 0, 'no answer buttons while it is quiet'));
  await page.getByTestId('talk-pen').click();
  assert.ok((await page.locator('[data-testid=story-row].pen').count()) >= 2, 'ready-made answers');
  await page.getByTestId('talk-stop').click();
  d = await doc();
  assert.equal(Object.values(d.objects).filter((o) => o.sticker).length, 0, 'face is gone');

  assert.deepEqual(errors, []);
  await browser.close();
  console.log('talk smoke: OK');
})().catch((e) => {
  console.error(e);
  process.exit(1);
});
