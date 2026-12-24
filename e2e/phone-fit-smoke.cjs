/** Phone layout: every button in the top bar and the timeline bar is fully on the screen without swiping sideways,
 *  on small and big phones, upright and on its side, with "All tools" off and on, timeline shown and hidden. */
const { chromium, devices } = require('playwright');
const assert = require('node:assert/strict');
const BASE = process.env.BASE_URL || 'http://localhost:4173';
const SHOTS = process.env.SHOTS;
const SIZES = [[360, 740], [412, 839], [839, 412]];
(async () => {
  const browser = await chromium.launch();
  for (const [width, height] of SIZES) {
    const ctx = await browser.newContext({ ...devices['Pixel 7'], viewport: { width, height } });
    const page = await ctx.newPage();
    await page.goto(BASE);
    await page.waitForSelector('.app.mobile .workspace');
    const check = async (label) => {
      await page.waitForTimeout(200);
      const off = await page.evaluate(() => {
        const out = [];
        for (const e of document.querySelectorAll('.topbar button, .tl-toolbar button, .tl-toolbar input, .tl-toolbar select')) {
          const r = e.getBoundingClientRect();
          if (!r.width) continue;
          const top = document.elementFromPoint(r.x + r.width / 2, r.y + r.height / 2);
          const covered = !top || !(e.contains(top) || top.contains(e));
          if (r.left < 0 || r.right > innerWidth + 0.5 || r.top < 0 || r.bottom > innerHeight || covered) out.push(e.title || e.textContent);
        }
        return out;
      });
      assert.deepEqual(off, [], `${width}x${height} ${label}: buttons off the screen or covered`);
      const ws = await page.locator('.workspace').boundingBox();
      assert.ok(ws.height >= 100, `${width}x${height} ${label}: canvas keeps room (${ws.height})`);
      if (SHOTS) await page.screenshot({ path: `${SHOTS}/${width}-${label.replace(/\W+/g, '-')}.png` });
      console.log(width, height, label, 'canvas', Math.round(ws.height));
    };
    await check('simple');
    await page.getByTestId('all-tools').tap();
    await check('all tools');
    await page.getByTestId('all-tools').tap();
    await page.tap('.tl-mobile-toggle');
    await check('timeline hidden');
    // The four buttons people need open with a tap, even with the timeline hidden.
    for (const sel of ['.export-btn', '.export-video-btn', '[data-testid=open-theme]', '[data-testid=open-story]']) {
      await page.tap(sel);
      await page.waitForSelector('.modal');
      await page.keyboard.press('Escape');
      await page.waitForSelector('.modal', { state: 'detached' });
    }
    await ctx.close();
  }
  await browser.close();
  console.log('phone fit smoke OK');
})().catch((e) => {
  console.error(e);
  process.exit(1);
});
