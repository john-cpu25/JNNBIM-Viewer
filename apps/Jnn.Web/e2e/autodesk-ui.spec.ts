import { expect, test, type Page } from '@playwright/test';
import * as fs from 'fs';

/** Navigation, ground grid, quick section, saved views and folding panels on a real IFC. */
async function openArch(page: Page) {
  await page.goto('/?debug=1');
  await expect(page.getByTestId('viewer-host')).toHaveAttribute('data-status', 'ready', { timeout: 20_000 });
  await page.getByRole('button', { name: /(Kiến trúc|Architecture) \(90 KB\)/i }).click();
  await expect(page.locator('text=Mở thành công')).toBeVisible({ timeout: 50_000 });
  await page.waitForTimeout(1500);
}

const state = (page: Page) => page.evaluate(() => window.__jnn!.getState() as any);

/** Page coordinates of a scene point. */
const onPage = (page: Page, point: number[]) =>
  page.evaluate((q) => {
    const v = window.__jnn!.viewer as any;
    const p = v.pivotMesh.position.clone().set(...q).project(v.world.camera.three);
    const r = document.querySelector('[data-testid=viewer-host]')!.getBoundingClientRect();
    return { x: r.left + ((p.x + 1) / 2) * r.width, y: r.top + ((1 - p.y) / 2) * r.height };
  }, point);

/** Hovers an element of the house and returns the point of the model under the cursor. */
async function hoverModel(page: Page) {
  const centres = await page.evaluate(async () => {
    const elements = (window.__jnn!.getState() as any).model.elements.filter((e: any) => /Slab|Wall/.test(e.category));
    const boxes = await (window.__jnn!.viewer as any).getElementBoxes(elements.map((e: any) => e.id));
    // Scene coordinates of the middle of each element.
    return [...boxes.values()].map((b: any) => [(b.min[0] + b.max[0]) / 2, (b.min[2] + b.max[2]) / 2, -(b.min[1] + b.max[1]) / 2]);
  });
  for (const centre of centres) {
    const { x, y } = await onPage(page, centre);
    await page.mouse.move(x - 3, y);
    await page.waitForTimeout(80);
    await page.mouse.move(x, y);
    await page.waitForTimeout(400);
    const point = await page.evaluate(() => (window.__jnn!.viewer as any).lastHover?.point.toArray() ?? null);
    if (point) return { x, y, point: point as number[] };
  }
  throw new Error('No model under the cursor');
}

test('orbit turns around the point under the cursor, the wheel zooms to it, the grid lies at the base', async ({ page }) => {
  test.setTimeout(90_000);
  await openArch(page);

  const grid = await page.evaluate(() => {
    const v = window.__jnn!.viewer as any;
    return { y: v.gridHelper.position.y, base: v.getCombinedThreeBounds().min.y };
  });
  expect(grid.y).toBeLessThan(grid.base);
  expect(grid.base - grid.y).toBeLessThan(0.1);

  const orbit = await hoverModel(page);
  await page.mouse.down();
  await page.mouse.move(orbit.x + 8, orbit.y, { steps: 2 });
  const pivot = await page.evaluate(() => (window.__jnn!.viewer as any).pivotMesh.position.toArray() as number[]);
  const start = await onPage(page, pivot);
  await page.mouse.move(orbit.x + 160, orbit.y + 50, { steps: 10 });
  await page.waitForTimeout(400);
  const end = await onPage(page, pivot);
  await page.mouse.up();
  expect(Math.hypot(pivot[0]! - orbit.point[0]!, pivot[1]! - orbit.point[1]!, pivot[2]! - orbit.point[2]!)).toBeLessThan(0.2);
  expect(Math.hypot(end.x - start.x, end.y - start.y)).toBeLessThan(2);

  await page.waitForTimeout(600);
  const zoom = await hoverModel(page);
  await page.mouse.wheel(0, -200);
  await page.waitForTimeout(1200);
  const after = await onPage(page, zoom.point);
  expect(Math.hypot(after.x - zoom.x, after.y - zoom.y)).toBeLessThan(12);
});

test('quick section, context menu and section by storey', async ({ page }) => {
  test.setTimeout(90_000);
  await openArch(page);

  await page.getByTestId('section-menu-btn').click();
  await page.getByTestId('section-menu-x').click();
  await expect.poll(async () => (await state(page)).section?.axis).toBe('x');
  await page.getByTestId('section-menu-btn').click();
  await page.getByTestId('section-menu-off').click();
  await expect.poll(async () => (await state(page)).section).toBeNull();

  // The storey cut must fall inside the model although the viewer moved it to the origin.
  await page.getByTestId('levels-dropdown-btn').click();
  await page.getByTestId('levels-section-checkbox').check();
  await page.getByTestId('level-item').first().click();
  const cut = await page.evaluate(() => {
    const s = (window.__jnn!.getState() as any).section;
    const b = (window.__jnn!.viewer as any).getModelBounds().value;
    return { min: s.min[2], max: s.max[2], low: b.min[2], high: b.max[2] };
  });
  expect(cut.min).toBeGreaterThanOrEqual(cut.low - 0.1);
  expect(cut.min).toBeLessThan(cut.high);

  await page.getByTestId('levels-dropdown-btn').click();
  await page.getByTestId('level-item-all').click();
  const { x, y } = await hoverModel(page);
  await page.mouse.click(x, y, { button: 'right' });
  await expect(page.getByTestId('viewer-menu')).toBeVisible();
  await expect.poll(async () => (await state(page)).selection.length).toBe(1);
  await page.getByTestId('viewer-menu-section-selection').click();
  await expect.poll(async () => (await state(page)).section?.kind).toBe('box');
});

test('V saves a view, the report carries its note, folded panels stay folded', async ({ page }) => {
  test.setTimeout(120_000);
  await openArch(page);
  await page.keyboard.press('v');
  await expect.poll(async () => (await state(page)).savedViews.length).toBe(1);

  await page.getByTestId('collapse-left').click();
  await page.getByTestId('collapse-right').click();
  await expect(page.getByTestId('explorer-panel')).toHaveCount(0);
  await page.getByTestId('rail-views').click();
  await expect(page.getByTestId('saved-views-panel')).toBeVisible();
  await page.getByTestId('view-note-input').fill('Kiểm tra mép sàn');
  await page.getByTestId('tab-views-btn').click();
  await expect.poll(async () => (await state(page)).savedViews[0].note).toBe('Kiểm tra mép sàn');

  const download = page.waitForEvent('download');
  await page.getByTestId('export-views-report-btn').click();
  const html = fs.readFileSync(await (await download).path(), 'utf8');
  expect(html).toContain('Kiểm tra mép sàn');
  expect(html).toContain('data:image/jpeg');

  await openArch(page);
  await expect(page.getByTestId('rail-left')).toBeVisible();
  await page.getByTestId('expand-left').click();
  await expect(page.getByTestId('explorer-panel')).toBeVisible();
  expect((await state(page)).savedViews).toHaveLength(1);
});

test('ViewCube: Home and the arrows of a face view', async ({ page }) => {
  test.setTimeout(90_000);
  await openArch(page);
  const heading = () =>
    page.evaluate(() => {
      const { position: p, target: t } = (window.__jnn!.viewer.getCamera() as any).value;
      const d = p.map((c: number, i: number) => c - t[i]);
      const l = Math.hypot(...d);
      return d.map((c: number) => Math.round((c / l) * 100) / 100 + 0).join(',');
    });
  await page.evaluate(() => (window.__jnn!.viewer as any).setViewPreset('front'));
  await expect.poll(heading, { timeout: 10_000 }).toBe('0,-1,0');
  await page.getByTestId('viewcube-face-arrows').getByRole('button', { name: 'Right' }).click();
  await expect.poll(heading, { timeout: 10_000 }).toBe('1,0,0');
  await page.getByTestId('viewcube-home').click();
  await expect.poll(heading, { timeout: 10_000 }).toBe('0.62,-0.62,0.49');
});

const camera = (page: Page) =>
  page.evaluate(() => {
    const c = (window.__jnn!.viewer.getCamera() as any).value;
    const d = c.position.map((v: number, i: number) => v - c.target[i]);
    const l = Math.hypot(...d);
    return { projection: c.projection as string, position: c.position as number[], up: d[2] / l };
  });

test('plan: flat view from above that pans but never turns, and gives the 3D view back', async ({ page }) => {
  test.setTimeout(90_000);
  await openArch(page);
  const before = await camera(page);

  await page.keyboard.press('t');
  await expect(page.getByTestId('plan-bar')).toBeVisible();
  await expect.poll(async () => (await camera(page)).up, { timeout: 10_000 }).toBeCloseTo(1, 4);
  const flat = await camera(page);
  expect(flat.projection).toBe('orthographic');

  const box = (await page.getByTestId('viewer-host').boundingBox())!;
  await page.mouse.move(box.x + box.width / 2, box.y + box.height / 2);
  await page.mouse.down();
  await page.mouse.move(box.x + box.width / 2 + 120, box.y + box.height / 2 + 60, { steps: 8 });
  await page.mouse.up();
  await page.keyboard.press('3');
  await page.waitForTimeout(600);
  const panned = await camera(page);
  // The camera's own direction: its position and target differ for a moment while a pan glides out.
  const down = await page.evaluate(() => {
    const v = window.__jnn!.viewer as any;
    return -v.world.camera.three.getWorldDirection(v.pivotMesh.position.clone()).y;
  });
  expect(down).toBeCloseTo(1, 6);
  expect(Math.hypot(panned.position[0]! - flat.position[0]!, panned.position[1]! - flat.position[1]!)).toBeGreaterThan(0.5);

  await page.getByTestId('plan-range-above').fill('2000');
  await page.getByTestId('plan-range-above').press('Enter');
  await expect.poll(async () => (await state(page)).plan.cutHeight).toBe(2);

  await page.getByTestId('plan-exit').click();
  await expect(page.getByTestId('plan-bar')).toHaveCount(0);
  await expect.poll(async () => (await camera(page)).projection).toBe('perspective');
  await page.waitForTimeout(500);
  const after = await camera(page);
  for (let i = 0; i < 3; i++) expect(after.position[i]).toBeCloseTo(before.position[i]!, 1);
  expect((await state(page)).section).toBeNull();
});

test('a perspective view saved earlier comes back exactly from the plan', async ({ page }) => {
  test.setTimeout(90_000);
  await openArch(page);
  await page.keyboard.press('v');
  await expect.poll(async () => (await state(page)).savedViews.length).toBe(1);
  const saved = await camera(page);
  await page.keyboard.press('t');
  await expect(page.getByTestId('plan-bar')).toBeVisible();
  await page.waitForTimeout(800);
  await page.getByTestId('tab-views-btn').click();
  await page.getByTestId('saved-view-card').click({ position: { x: 80, y: 12 } });
  // Poll: the camera flies back, slowly on a software renderer.
  await expect
    .poll(
      async () => {
        const back = await camera(page);
        return back.projection === 'perspective' ? Math.hypot(...back.position.map((v, i) => v - saved.position[i]!)) : Infinity;
      },
      { timeout: 15_000 },
    )
    .toBeLessThan(0.01);
  await expect(page.getByTestId('plan-bar')).toHaveCount(0);
});

test('small section box: click a point, change its size', async ({ page }) => {
  test.setTimeout(90_000);
  await openArch(page);
  await page.keyboard.press('c');
  const { x, y, point } = await hoverModel(page);
  await page.mouse.click(x, y);
  await expect.poll(async () => (await state(page)).section?.kind).toBe('box');
  const box = (await state(page)).section;
  // Scene (x, y, z) is model (x, -z, y).
  const centre = [point[0]!, -point[2]!, point[1]!];
  for (let i = 0; i < 3; i++) {
    expect(box.max[i] - box.min[i]).toBeCloseTo(4, 3);
    expect(Math.abs((box.max[i] + box.min[i]) / 2 - centre[i]!)).toBeLessThan(0.3);
  }
  await page.getByTestId('small-box-2').click();
  await expect.poll(async () => { const s = (await state(page)).section; return s.max[0] - s.min[0]; }).toBeCloseTo(2, 3);
  await page.getByTestId('section-panel-collapse').click();
  await expect(page.getByTestId('small-box-2')).toHaveCount(0);
});

test('a view straight at a side is flat, and turning away brings perspective back', async ({ page }) => {
  test.setTimeout(90_000);
  await openArch(page);
  /** How far apart, in pixels, the lowest and highest point of one vertical edge appear. */
  const lean = () =>
    page.evaluate(() => {
      const v = window.__jnn!.viewer as any;
      const b = v.getCombinedThreeBounds();
      const c = v.world.renderer.three.domElement;
      const at = (y: number) => b.min.clone().setY(y).project(v.world.camera.three);
      const [low, high] = [at(b.min.y), at(b.max.y)];
      return Math.hypot(((high.x - low.x) * c.clientWidth) / 2, ((high.y - low.y) * c.clientHeight) / 2);
    });
  await page.evaluate(() => (window.__jnn!.viewer as any).setViewPreset('top'));
  await expect.poll(async () => (await camera(page)).projection).toBe('orthographic');
  await expect.poll(lean, { timeout: 10_000 }).toBeLessThan(0.5);
  await expect.poll(async () => (await state(page)).projection).toBe('orthographic');

  // From side to side it stays flat.
  await page.evaluate(() => (window.__jnn!.viewer as any).setViewPreset('front'));
  await page.waitForTimeout(1200);
  await page.getByTestId('viewcube-face-arrows').getByRole('button', { name: 'Right' }).click();
  await page.waitForTimeout(1200);
  expect((await camera(page)).projection).toBe('orthographic');

  const box = (await page.getByTestId('viewer-host').boundingBox())!;
  await page.mouse.move(box.x + box.width / 2, box.y + box.height / 2);
  await page.mouse.down();
  await page.mouse.move(box.x + box.width / 2 + 120, box.y + box.height / 2 + 60, { steps: 8 });
  await page.mouse.up();
  await expect.poll(async () => (await camera(page)).projection).toBe('perspective');
  await expect.poll(async () => (await state(page)).projection).toBe('perspective');
  // The camera stays outside the house.
  await page.waitForTimeout(600);
  const outside = await page.evaluate(() => {
    const v = window.__jnn!.viewer as any;
    return !v.getCombinedThreeBounds().containsPoint(v.world.camera.three.position);
  });
  expect(outside).toBe(true);

  // Walking needs perspective, also when it starts from a flat view.
  await page.evaluate(() => (window.__jnn!.viewer as any).setViewPreset('front'));
  await expect.poll(async () => (await camera(page)).projection).toBe('orthographic');
  await page.evaluate(() => (window.__jnn!.viewer as any).setWalkMode(true));
  await expect
    .poll(() => page.evaluate(() => { const c = (window.__jnn!.viewer as any).world.camera; return [c.mode.id, c.projection.current].join(); }))
    .toBe('FirstPerson,Perspective');
  await page.evaluate(() => (window.__jnn!.viewer as any).setWalkMode(false));
  await expect.poll(async () => (await state(page)).projection).toBe('perspective');

  // A projection the user chose stays.
  await page.keyboard.press('p');
  await expect.poll(async () => (await camera(page)).projection).toBe('orthographic');
  await page.evaluate(() => (window.__jnn!.viewer as any).setViewPreset('top'));
  await page.evaluate(() => (window.__jnn!.viewer as any).setViewPreset('iso'));
  await page.waitForTimeout(1200);
  expect((await camera(page)).projection).toBe('orthographic');
});

test('a line drawn on the plan opens a flat section, and leads back to the same plan', async ({ page }) => {
  // Software rendering needs over a second for each frame of a flat view: fewer pixels, more patience.
  test.setTimeout(200_000);
  await page.setViewportSize({ width: 900, height: 620 });
  await page.addInitScript(() => localStorage.setItem('jnn-panels', '{"explorer":false,"properties":false}'));
  await openArch(page);
  await page.keyboard.press('t');
  await expect(page.getByTestId('plan-bar')).toBeVisible();
  await page.waitForTimeout(800);
  const plan = await camera(page);

  await page.getByTestId('plan-draw-section').click();
  await expect(page.getByTestId('section-line-hint')).toBeVisible();
  await page.keyboard.press('Escape');
  await expect(page.getByTestId('section-line-hint')).toHaveCount(0);
  await expect(page.getByTestId('plan-bar')).toBeVisible();

  await page.keyboard.press('s');
  const box = (await page.getByTestId('viewer-host').boundingBox())!;
  const [x, y] = [box.x + box.width / 2, box.y + box.height / 2];
  await page.mouse.click(x - 100, y);
  // Slightly off the horizontal: it snaps.
  await page.mouse.move(x + 90, y + 4, { steps: 4 });
  await page.mouse.click(x + 100, y + 4);
  await expect(page.getByTestId('section-bar')).toBeVisible({ timeout: 20_000 });
  await expect(page.getByTestId('plan-bar')).toHaveCount(0);
  const drawn = await state(page);
  expect(drawn.sections[0].rotation).toBeCloseTo(0, 6);
  expect(drawn.selection).toHaveLength(0);
  const view = () =>
    page.evaluate(() => {
      const c = (window.__jnn!.viewer.getCamera() as any).value;
      const d = c.position.map((v: number, i: number) => v - c.target[i]);
      const l = Math.hypot(...d);
      return `${c.projection} ${d.map((v: number) => Math.round(v / l) + 0).join()}`;
    });
  await expect.poll(view, { timeout: 30_000 }).toBe('orthographic 0,-1,0');

  await page.getByTestId('section-view-flip').click();
  await expect.poll(view, { timeout: 30_000 }).toBe('orthographic 0,1,0');
  const flipped = (await state(page)).section;
  expect(flipped.max[1]).toBeCloseTo(drawn.section.min[1], 6);

  await page.getByTestId('section-view-plan').click();
  await expect(page.getByTestId('plan-bar')).toBeVisible({ timeout: 20_000 });
  // The camera counts as moved once a frame is drawn, which can take half a minute on a busy machine.
  await expect
    .poll(async () => Math.hypot(...(await camera(page)).position.map((v, i) => v - plan.position[i]!)), { timeout: 60_000 })
    .toBeLessThan(0.05);
  await page.getByTestId('plan-exit').click();
  await expect.poll(async () => (await camera(page)).projection, { timeout: 30_000 }).toBe('perspective');
  expect((await state(page)).section).toBeNull();
});

test('colour filter: grey until a colour is picked, and the colour survives hover and selection', async ({ page }) => {
  test.setTimeout(150_000);
  await openArch(page);
  /** Colours painted on the elements of a category, as the engine knows them. */
  const painted = (category: string) =>
    page.evaluate(async (cat) => {
      const v = window.__jnn!.viewer as any;
      const [[modelId, { model }]] = [...v.modelsMap];
      const ids = (window.__jnn!.getState() as any).model.elements
        .filter((e: any) => e.category === cat)
        .map((e: any) => Number(e.id.slice(modelId.length + 1)));
      const found = await model.getHighlight(ids);
      // Linear components, as Three.js stores them.
      const byte = (c: number) => Math.round((c <= 0.0031308 ? c * 12.92 : 1.055 * c ** (1 / 2.4) - 0.055) * 255);
      const hex = ({ r, g, b }: any) => [r, g, b].map((c) => byte(c).toString(16).padStart(2, '0')).join('');
      return [...new Set(found.map((m: any) => (m?.color ? hex(m.color) : 'none')))].join();
    }, category);
  const category = await page.evaluate(() => {
    const count = new Map<string, number>();
    for (const e of (window.__jnn!.getState() as any).model.elements) if (/Wall/.test(e.category)) count.set(e.category, (count.get(e.category) ?? 0) + 1);
    return [...count].sort((a, b) => b[1] - a[1])[0]![0];
  });

  await page.keyboard.press('k');
  await expect(page.getByTestId('color-filter-panel')).toBeVisible();
  expect(await painted(category)).toBe('none');
  /** How much of the picture is pure red and pure blue, in the light or in the shade. */
  const drawn = () =>
    page.evaluate(async () => {
      const img = new Image();
      img.src = (await (window.__jnn!.viewer as any).captureScreenshot({ mimeType: 'image/png' })) as string;
      await img.decode();
      const c = document.createElement('canvas');
      [c.width, c.height] = [img.width, img.height];
      const g = c.getContext('2d')!;
      g.drawImage(img, 0, 0);
      const px = g.getImageData(0, 0, c.width, c.height).data;
      const seen = { red: false, blue: false };
      for (let i = 0; i < px.length; i += 4) {
        const [r, gr, b] = [px[i]!, px[i + 1]!, px[i + 2]!];
        if (r > 60 && gr < 6 && b < 6) seen.red = true;
        if (b > 60 && gr < 6 && r < 6) seen.blue = true;
      }
      return seen;
    });
  // Another colour for the only category that is painted: the engine has to draw it as well, not just know it.
  await page.getByTestId(`category-color-${category}`).fill('#ff0000');
  await expect.poll(drawn, { timeout: 30_000 }).toEqual({ red: true, blue: false });
  await page.getByTestId(`category-color-${category}`).fill('#0000ff');
  await expect.poll(drawn, { timeout: 30_000 }).toEqual({ red: false, blue: true });
  await page.getByTestId(`category-color-${category}`).fill('#e67e22');
  await expect.poll(() => painted(category)).toBe('e67e22');

  // The panel lies over the small house.
  await page.getByTestId('color-filter-collapse').click();
  const { x, y } = await hoverModel(page);
  await page.mouse.click(x, y);
  await expect.poll(async () => (await state(page)).selection.length).toBe(1);
  await page.keyboard.press('Escape');
  await page.mouse.move(5, 5);
  await expect.poll(() => painted(category)).toBe('e67e22');

  await page.keyboard.press('k');
  await expect.poll(() => painted(category)).toBe('none');

  // The page opens grey, and remembers the colours for when the filter is turned on.
  await openArch(page);
  expect(await painted(category)).toBe('none');
  await page.keyboard.press('k');
  await expect.poll(() => painted(category)).toBe('e67e22');
});

test('flat views show the whole building, also from right in front of a wall', async ({ page }) => {
  // Software rendering needs over a second for each frame of a flat view: fewer pixels, more patience.
  test.setTimeout(150_000);
  await page.setViewportSize({ width: 900, height: 620 });
  await page.addInitScript(() => localStorage.setItem('jnn-panels', '{"explorer":false,"properties":false}'));
  await openArch(page);
  await page.evaluate(() => (window.__jnn!.viewer as any).setGridVisible(false));
  /** Share of the picture, in percent, that is not background. */
  const drawn = () =>
    page.evaluate(async () => {
      const img = new Image();
      img.src = (await (window.__jnn!.viewer as any).captureScreenshot({ mimeType: 'image/png' })) as string;
      await img.decode();
      const c = document.createElement('canvas');
      [c.width, c.height] = [img.width, img.height];
      const g = c.getContext('2d')!;
      g.drawImage(img, 0, 0);
      const d = g.getImageData(0, 0, c.width, c.height).data;
      let n = 0;
      for (let k = 0; k < d.length; k += 4) if ([0, 1, 2].some((j) => Math.abs(d[k + j]! - d[j]!) > 12)) n++;
      return (n / (d.length / 4)) * 100;
    });
  const show = (view: string) => page.evaluate((v) => (window.__jnn!.viewer as any).setViewPreset(v), view);
  const flat = () => expect.poll(async () => (await camera(page)).projection, { timeout: 30_000 }).toBe('orthographic');

  await show('front');
  await flat();
  await page.waitForTimeout(4000);
  const whole = await drawn();
  expect(whole).toBeGreaterThan(2);

  // Where zooming in ends, inside the house and looking out of it: most of it is out of sight.
  await page.evaluate(() => {
    const v = window.__jnn!.viewer as any;
    const { min, max } = v.getCombinedThreeBounds();
    const [x, y, z] = [max.x - 0.5, (min.y + max.y) / 2, (min.z + max.z) / 2];
    v.setCamera({ position: [x, -z, y], target: [x + 0.3, -z, y], projection: 'perspective' });
  });
  await expect.poll(async () => (await camera(page)).projection, { timeout: 30_000 }).toBe('perspective');
  await page.waitForTimeout(2500);
  await show('front');
  await flat();
  await expect.poll(async () => Math.abs((await drawn()) - whole), { timeout: 40_000 }).toBeLessThan(whole * 0.03);
});

test('a file opened again, from the cache, has its storeys and plans at the same height', async ({ page }) => {
  test.setTimeout(120_000);
  const model = () =>
    page.evaluate(() => {
      const { storeys, projectRotation, elements } = (window.__jnn!.getState() as any).model;
      return { storeys, projectRotation, elements: elements.length };
    });
  await openArch(page);
  const fresh = await model();
  await page.evaluate(() => (window.__jnn!.viewer as any).waitForCache?.());
  await openArch(page);
  expect(await model()).toEqual(fresh);

  await page.keyboard.press('t');
  await expect(page.getByTestId('plan-bar')).toBeVisible({ timeout: 20_000 });
  const cut = await page.evaluate(() => {
    const { section } = window.__jnn!.getState() as any;
    const { min, max } = (window.__jnn!.viewer as any).getModelBounds().value;
    return { at: section.max[2], low: min[2], high: max[2] };
  });
  expect(cut.at).toBeGreaterThan(cut.low);
  expect(cut.at).toBeLessThan(cut.high);
});
