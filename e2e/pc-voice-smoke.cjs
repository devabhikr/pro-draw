/**
 * PC voice: the Story panel uses the voice helper on this computer
 * (voice-helper/prodraw_voice.py, here in --fake test mode without the big model).
 * Checks: helper found, your voice clip, make voices, style change remakes them,
 * Hindi keeps the PC voice, and a clear message when the helper is not running.
 */
const { chromium } = require('playwright');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const { spawn } = require('node:child_process');
const BASE = process.env.BASE_URL || 'http://localhost:4173';

function tone(seconds, rate = 16000) {
  const n = seconds * rate;
  const b = Buffer.alloc(44 + n * 2);
  b.write('RIFF', 0); b.writeUInt32LE(36 + n * 2, 4); b.write('WAVE', 8); b.write('fmt ', 12);
  b.writeUInt32LE(16, 16); b.writeUInt16LE(1, 20); b.writeUInt16LE(1, 22); b.writeUInt32LE(rate, 24); b.writeUInt32LE(rate * 2, 28); b.writeUInt16LE(2, 32); b.writeUInt16LE(16, 34);
  b.write('data', 36); b.writeUInt32LE(n * 2, 40);
  for (let i = 0; i < n; i++) b.writeInt16LE(Math.round(8000 * Math.sin((2 * Math.PI * 220 * i) / rate)), 44 + i * 2);
  return b;
}

(async () => {
  const helper = spawn('python3', [path.join(__dirname, '../voice-helper/prodraw_voice.py'), '--fake'], { stdio: ['ignore', 'pipe', 'inherit'] });
  await new Promise((r) => helper.stdout.on('data', (d) => /ready/.test(String(d)) && r()));
  const browser = await chromium.launch();
  const page = await browser.newPage({ viewport: { width: 1440, height: 900 } });
  const errors = [];
  page.on('pageerror', (e) => errors.push(String(e)));
  page.on('console', (m) => m.type() === 'error' && !/Failed to load resource|ERR_CONNECTION_REFUSED/i.test(m.text()) && errors.push(m.text()));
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

  await page.click('[data-testid=open-story]');
  await page.waitForSelector('[data-testid=story-row]');
  await page.click('[data-testid=story-fill]');
  await page.selectOption('label:has-text("Voice") select', 'pc-en');
  await page.waitForSelector('[data-testid=pc-status]:has-text("ready")');
  assert.equal(await page.getAttribute('[data-testid=pc-setup]', 'href'), 'prodraw-voice-setup.bat');
  const bat = await page.evaluate(async () => (await fetch('prodraw-voice-setup.bat')).text());
  assert.ok(bat.includes('###PRODRAW-PYTHON###') && bat.includes('def main():'), 'setup file has the helper inside');

  // Your voice clip.
  await page.setInputFiles('[data-testid=pc-file]', { name: 'me.wav', mimeType: 'audio/wav', buffer: tone(8) });
  await page.waitForSelector('[data-testid=pc-ref]');
  const clip = await page.textContent('[data-testid=pc-ref]');
  assert.match(clip, /8\.0 s/);
  await page.screenshot({ path: 'e2e/pc-voice-panel.png' });

  await page.click('[data-testid=story-make]');
  await page.waitForSelector('[data-testid=story-make]:has-text("All voices made")', { timeout: 60000 });
  const made = await page.evaluate(() => Object.values(window.prodraw.documentStore.getState().doc.story.lines).filter((l) => l.audio));
  console.log('pc voices', made.length, made.slice(0, 3).map((l) => l.audio.length.toFixed(1)));
  assert.ok(made.length >= 3 && made.every((l) => l.audio.length > 0.3 && l.audio.key.startsWith('pc-en~')));

  // A new style means new voices.
  await page.selectOption('label:has-text("Style") select', '0.8');
  await page.waitForSelector(`[data-testid=story-make]:has-text("Make voices (${made.length})")`);

  // Hindi keeps the PC voice.
  await page.selectOption('label:has-text("Language") select', 'hi');
  assert.equal(await page.evaluate(() => window.prodraw.documentStore.getState().doc.story.voice), 'pc-hi');

  // Helper stopped: a clear message.
  helper.kill();
  await new Promise((r) => setTimeout(r, 500));
  await page.click('[data-testid=story-make]');
  await page.waitForSelector('text=/PC voice is not running/', { timeout: 15000 });

  console.log('errors', JSON.stringify(errors));
  assert.deepEqual(errors, []);
  console.log('PC VOICE OK');
  await browser.close();
})().catch((e) => {
  console.error(e);
  process.exit(1);
});
