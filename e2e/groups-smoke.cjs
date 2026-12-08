/** Layer groups smoke test: group → hide/lock/fade via the group → drag a layer in → duplicate → delete → undo → ungroup. */
const { chromium } = require('playwright');
const assert = require('node:assert/strict');
const BASE = process.env.BASE_URL || 'http://localhost:4173';
(async () => {
  const browser = await chromium.launch();
  const page = await browser.newPage({ viewport: { width: 1440, height: 900 } });
  // This test uses tools that are hidden until "All tools" is on.
  await page.addInitScript(() => localStorage.setItem('prodraw.prefs.v1', JSON.stringify({ ...JSON.parse(localStorage.getItem('prodraw.prefs.v1') || '{}'), allTools: true })));
  const errors = [];
  page.on('pageerror', (e) => errors.push(String(e)));
  page.on('console', (m) => m.type() === 'error' && errors.push(m.text()));
  await page.goto(BASE);
  await page.waitForSelector('.workspace');
  await page.waitForTimeout(400);
  const ws = await page.locator('.workspace').boundingBox();
  const at = async (x, y) => {
    const s = await page.evaluate(([x, y]) => window.prodraw.viewStore.getState().toScreen({ x, y }), [x, y]);
    return [ws.x + s.x, ws.y + s.y];
  };
  const rect = async (x0, y0, x1, y1) => {
    await page.keyboard.press('u');
    await page.click('text=Rectangle');
    let [x, y] = await at(x0, y0);
    await page.mouse.move(x, y);
    await page.mouse.down();
    [x, y] = await at(x1, y1);
    await page.mouse.move(x, y, { steps: 3 });
    await page.mouse.up();
  };
  const state = () =>
    page.evaluate(() => {
      const d = window.prodraw.documentStore.getState().doc;
      return {
        names: d.layerOrder.map((x) => d.layers[x].name),
        groups: d.layerOrder.filter((x) => d.layers[x].type === 'group'),
        parents: Object.fromEntries(d.layerOrder.map((x) => [d.layers[x].name, d.layers[x].parentId ? d.layers[d.layers[x].parentId].name : null])),
        active: window.prodraw.selectionStore.getState().activeLayerId,
      };
    });

  await rect(200, 200, 500, 500); // on Layer 1
  await page.click('button[title="Add vector layer"]');
  await rect(700, 200, 1000, 500); // on Layer 2
  let s = await state();
  const l1 = s.names[0];
  const l2 = s.names[1];

  // Group the active layer (Layer 2).
  await page.click('button[title="Put this layer in a new group"]');
  s = await state();
  assert.equal(s.groups.length, 1);
  assert.equal(s.parents[l2], 'Group 1');
  assert.equal(s.names[s.names.length - 1], 'Group 1');

  // Hide the group: its layer disappears from the canvas and can't be hit.
  const groupRow = page.locator(`[data-layer-row="${s.groups[0]}"]`);
  await groupRow.locator('button[title="Hide group"]').click();
  const l2id = await page.evaluate((n) => { const d = window.prodraw.documentStore.getState().doc; return d.layerOrder.find((x) => d.layers[x].name === n); }, l2);
  const hidden = await page.evaluate((id) => getComputedStyle(document.querySelector(`[data-layer="${id}"]`)).display, l2id);
  assert.equal(hidden, 'none');
  await groupRow.locator('button[title="Show group"]').click();

  // Group opacity applies to members.
  await page.evaluate((g) => window.prodraw.documentStore.getState().apply('fade', (d) => ({ ...d, layers: { ...d.layers, [g]: { ...d.layers[g], opacity: 0.4 } } })), s.groups[0]);
  const op = await page.evaluate((id) => getComputedStyle(document.querySelector(`[data-layer="${id}"]`)).opacity, l2id);
  assert.equal(op, '0.4');

  // Drag Layer 1 onto the lower half of the group row: it joins the group.
  const l1id = await page.evaluate((n) => { const d = window.prodraw.documentStore.getState().doc; return d.layerOrder.find((x) => d.layers[x].name === n); }, l1);
  const src = page.locator(`[data-layer-row="${l1id}"]`);
  const box = await groupRow.boundingBox();
  await src.dragTo(groupRow, { targetPosition: { x: 40, y: box.height - 3 } });
  s = await state();
  assert.equal(s.parents[l1], 'Group 1');
  await page.locator('.layer-panel, .layers, body').first().screenshot({ path: 'e2e/groups.png' }).catch(() => {});

  // Collapse hides member rows.
  await groupRow.locator('button[title="Collapse"]').click();
  assert.equal(await page.locator(`[data-layer-row="${l1id}"]`).count(), 0);
  await groupRow.locator('button[title="Expand"]').click();

  // Duplicate the group copies both layers and their shapes.
  await groupRow.click();
  await page.click('button[title="Duplicate layer"]');
  const dup = await page.evaluate(() => { const d = window.prodraw.documentStore.getState().doc; return { layers: d.layerOrder.length, objects: Object.keys(d.objects).length }; });
  assert.equal(dup.layers, 6);
  assert.equal(dup.objects, 4);
  await page.keyboard.press('Control+z');

  // Delete the group removes it with its layers; undo brings everything back.
  // (The last layers of a project can't be deleted, so add one outside the group first.)
  await groupRow.click();
  await page.click('button[title="Delete group and its layers"]');
  assert.equal((await state()).groups.length, 1, 'refused: would leave no layer');
  await page.click('button[title="Add vector layer"]');
  s = await state();
  assert.equal(s.parents[s.names[s.names.length - 1]], null, 'new layer above a group stays outside it');
  await groupRow.click();
  const before = s.names.length;
  await page.click('button[title="Delete group and its layers"]');
  assert.equal((await state()).names.length, before - 3);
  await page.keyboard.press('Control+z');
  assert.equal((await state()).names.length, before);
  await page.keyboard.press('Control+z');

  // Ungroup keeps both layers.
  await groupRow.click();
  await page.click('button[title="Ungroup (keep the layers)"]');
  s = await state();
  assert.equal(s.groups.length, 0);
  assert.deepEqual(s.names.sort(), [l1, l2].sort());

  // Groups survive save and reload.
  await page.keyboard.press('Control+z');
  await page.waitForTimeout(1500);
  await page.reload();
  await page.waitForSelector('.workspace');
  await page.waitForTimeout(800);
  s = await state();
  assert.equal(s.groups.length, 1, 'group restored after reload');

  console.log('errors', errors);
  assert.deepEqual(errors, []);
  console.log('GROUPS OK');
  await browser.close();
})().catch((e) => {
  console.error(e);
  process.exit(1);
});
