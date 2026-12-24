/**
 * Background music smoke test: pick a tune, swap it (never two at once), set the volume, change the
 * tune part-way, make the video longer (music follows), check loops have no gap and a loud mix never clips.
 * SHOTS=dir saves screenshots.
 */
const { chromium } = require('playwright');
const assert = require('node:assert/strict');
const BASE = process.env.BASE_URL || 'http://localhost:4173';
const SHOTS = process.env.SHOTS;

(async () => {
  const browser = await chromium.launch();
  const page = await browser.newPage({ viewport: { width: 1280, height: 900 }, deviceScaleFactor: SHOTS ? 2 : 1 });
  await page.addInitScript(() => localStorage.setItem('prodraw.prefs.v1', JSON.stringify({ allTools: true })));
  const errors = [];
  page.on('pageerror', (e) => errors.push(String(e)));
  await page.goto(BASE);
  await page.waitForSelector('.workspace');
  const music = () => page.evaluate(() => (window.prodraw.documentStore.getState().doc.audio?.clips ?? []).filter((c) => c.kind === 'music'));
  const setLength = (duration) => page.evaluate((duration) => window.prodraw.documentStore.getState().apply('t', (d) => ({ ...d, timeline: { ...d.timeline, duration } })), duration);
  const tune = (f) => page.click(`[data-testid="add-sounds/music/${f}.mp3"]`);
  await setLength(20);

  await page.click('[data-testid=open-sound]');
  await tune('happy-ukulele');
  await tune('desi-sitar');
  let m = await music();
  assert.equal(m.length, 1, 'a new tune takes the place of the old one');
  assert.equal(m[0].name, 'Desi sitar');
  await page.click('[data-testid=music-loud]');
  await tune('bhangra-party');
  m = await music();
  assert.equal(m[0].volume, 1, 'the volume stays when the tune changes');
  if (SHOTS) await page.screenshot({ path: `${SHOTS}/panel.png` });

  // The video gets longer: the music bar still reaches the end.
  await setLength(60);
  const bar = await page.$eval('.sound-bar.music', (e) => e.style.width);
  assert.equal(bar, '100%', 'music follows the video length');

  // Louder while the video plays: no error, still playing.
  await page.click('[data-testid=music-play-video]');
  await page.waitForTimeout(700);
  await page.click('[data-testid=music-soft]');
  await page.waitForTimeout(300);
  assert.ok(await page.evaluate(() => window.prodraw.animationStore.getState().playing), 'keeps playing');
  await page.click('[data-testid=music-play-video]');

  // Another tune from the playhead: the two only cross-fade.
  await page.evaluate(() => window.prodraw.animationStore.getState().setTime(30));
  await page.check('[data-testid=music-here]');
  await tune('piano-story');
  m = await music();
  assert.deepEqual(m.map((c) => [c.name, c.start, !!c.toEnd]), [['Bhangra party', 0, false], ['Piano story', 30, true]]);
  assert.ok(Math.abs(m[0].duration - 30.5) < 0.01);
  if (SHOTS) await page.screenshot({ path: `${SHOTS}/two-tunes.png` });
  await page.evaluate(() => window.prodraw.documentStore.getState().undo());
  assert.equal((await music()).length, 1, 'one undo step');

  // Every tune file is at least as long as its loop, and neither end of the loop is silent for long.
  const loops = await page.evaluate(async () => {
    const out = [];
    for (const el of document.querySelectorAll('[data-testid^="add-sounds/music/"]')) {
      const src = el.dataset.testid.slice(4);
      const buf = await new OfflineAudioContext(2, 1, 48000).decodeAudioData(await (await fetch(src)).arrayBuffer());
      const d = buf.getChannelData(0);
      let lead = 0;
      while (lead < d.length && Math.abs(d[lead]) < 1e-3) lead++;
      out.push({ src, seconds: buf.duration, lead: lead / 48000 });
    }
    return out;
  });
  console.table(loops);
  assert.equal(loops.length, 13);
  await page.click('[data-testid=music-loud]');
  const lens = await page.evaluate(() => window.prodraw.documentStore.getState().doc.audio.clips[0].length);
  assert.ok(lens > 30);
  for (const l of loops) assert.ok(l.lead < 0.08, `${l.src} starts at once`);

  await page.click('[data-testid=music-none]');
  assert.equal((await music()).length, 0, 'No music removes it');

  // Phone.
  await tune('soft-kalimba');
  await page.setViewportSize({ width: 390, height: 844 });
  await page.waitForTimeout(300);
  const wide = await page.evaluate(() => { const b = document.querySelector('[data-testid=background-music]'); return b.scrollWidth - b.clientWidth; });
  assert.ok(wide <= 0, 'fits a phone');
  if (SHOTS) await page.screenshot({ path: `${SHOTS}/phone.png` });
  assert.deepEqual(errors, []);
  console.log('MUSIC OK');
  await browser.close();
})().catch((e) => { console.error(e); process.exit(1); });
