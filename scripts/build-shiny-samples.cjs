/**
 * Paints the round samples of the shiny textures (src/assets/shiny-samples.webp).
 * Run it after changing engine/rendering/shinyTextures.ts, with the dev server on:
 *   npx vite --port 5199 &  node scripts/build-shiny-samples.cjs
 */
const { chromium } = require('playwright');
const fs = require('node:fs');
const path = require('node:path');
(async () => {
  const browser = await chromium.launch();
  const page = await browser.newPage();
  await page.goto(process.env.BASE_URL || 'http://localhost:5199');
  const b64 = await page.evaluate(async () => {
    const { SHINY, SHINY_NAMES, shinyMarkup } = await import('/src/engine/rendering/shinyTextures.ts');
    const { resolveArt } = await import('/src/engine/animation/realBrushArt.ts');
    const S = 96;
    const body = SHINY_NAMES.map((n, i) => {
      const box = { minX: i * S, minY: 0, maxX: (i + 1) * S, maxY: S };
      return `<defs>${shinyMarkup({ kind: 'texture', texture: n, color: SHINY[n].color, scale: 0.45, strength: 1 }, `s${i}`, box)}</defs><rect x="${i * S}" width="${S}" height="${S}" fill="url(#s${i})"/>`;
    }).join('');
    const w = S * SHINY_NAMES.length;
    const im = new Image();
    im.src = URL.createObjectURL(new Blob([resolveArt(`<svg xmlns="http://www.w3.org/2000/svg" width="${w}" height="${S}">${body}</svg>`, 'data')], { type: 'image/svg+xml' }));
    await im.decode();
    const c = document.createElement('canvas');
    c.width = w;
    c.height = S;
    c.getContext('2d').drawImage(im, 0, 0);
    return c.toDataURL('image/webp', 0.85).split(',')[1];
  });
  fs.writeFileSync(path.join(__dirname, '../src/assets/shiny-samples.webp'), Buffer.from(b64, 'base64'));
  await browser.close();
})();
