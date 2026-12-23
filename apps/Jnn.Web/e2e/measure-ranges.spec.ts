import { expect, test, type Page } from '@playwright/test';

/** Dimensions, quantities of a storey, and view ranges, on a real IFC. */
async function openArch(page: Page) {
  // Software rendering needs over a second for each frame of a flat view: fewer pixels help.
  await page.setViewportSize({ width: 1000, height: 640 });
  await page.addInitScript(() => localStorage.setItem('jnn-panels', '{"explorer":false,"properties":false}'));
  await page.goto('/?debug=1');
  await expect(page.getByTestId('viewer-host')).toHaveAttribute('data-status', 'ready', { timeout: 20_000 });
  await page.getByRole('button', { name: /(Kiến trúc|Architecture) \(90 KB\)/i }).click();
  await expect(page.locator('text=Mở thành công')).toBeVisible({ timeout: 50_000 });
  // The sample also holds a stray object 37 m away.
  // Nor should the block around the house, which stands for its volume, be in the way.
  await page.evaluate(() => {
    const { viewer, getState } = window.__jnn as any;
    viewer.setHidden(getState().model.elements.filter((e: any) => /Proxy/.test(e.category)).map((e: any) => e.id));
    viewer.fitToView(getState().model.elements.filter((e: any) => /Wall|Slab/.test(e.category)).map((e: any) => e.id));
  });
  await page.waitForTimeout(1200);
}

const state = (page: Page) => page.evaluate(() => window.__jnn!.getState() as any);

/** Page coordinates of points in the model. */
const onPage = (page: Page, points: number[][]) =>
  page.evaluate((list) => {
    const r = document.querySelector('[data-testid=viewer-host]')!.getBoundingClientRect();
    return list.map((q) => {
      const p = (window.__jnn!.viewer as any).modelToScreen(q);
      return { x: r.left + p.x, y: r.top + p.y };
    });
  }, points);

/** The outer wall of the house on the side the camera looks from. It runs along Y; its outer face is at `max[0]`. */
const outerWall = (page: Page) =>
  page.evaluate(async () => {
    const { viewer, getState } = window.__jnn as any;
    const walls = getState().model.elements.filter((e: any) => /Wall/.test(e.category));
    const boxes = [...(await viewer.getElementBoxes(walls.map((e: any) => e.id)))] as [string, { min: number[]; max: number[] }][];
    const [id, box] = boxes.sort(([, a], [, b]) => b.max[0]! - a.max[0]!)[0]!;
    return { storey: walls.find((e: any) => e.id === id).storey as string, min: box.min, max: box.max };
  });

test('volume and floor area of a whole storey, without anything painted over the model', async ({ page }) => {
  test.setTimeout(120_000);
  await openArch(page);
  const wall = await outerWall(page);
  const [at] = await onPage(page, [[wall.max[0]!, (wall.min[1]! + wall.max[1]!) / 2, wall.min[2]! + 0.8]]);
  const drawn = () => page.evaluate(() => (window.__jnn!.viewer as any).world.scene.three.children.length as number);

  await page.keyboard.press('m');
  await page.getByRole('radio', { name: /^(Volume|Thể tích)$/ }).click();
  const before = await drawn();
  await page.mouse.move(at!.x - 4, at!.y);
  await page.mouse.move(at!.x, at!.y);
  await expect.poll(async () => (await state(page)).hovered, { timeout: 15_000 }).not.toBeNull();
  await page.waitForTimeout(400);
  // The engine's own tool laid a white sheet over the hovered slab here.
  expect(await drawn()).toBe(before);

  const clicked = await page.evaluate(() => {
    const s = window.__jnn!.getState() as any;
    return s.byId.get(s.hovered);
  });
  await page.mouse.click(at!.x, at!.y);
  await expect(page.getByTestId('measure-item')).toHaveCount(1, { timeout: 15_000 });
  const measured = await state(page);
  const storey = measured.model.elements.filter((e: any) => e.storey === clicked.storey);
  expect(measured.selection).toHaveLength(storey.length);
  expect(measured.measurements[0]).toMatchObject({ tool: 'volume', unit: 'm3', label: clicked.storey });
  // The engine adds up the same shapes its own way.
  const engine = await page.evaluate(async (ids) => {
    const [{ model }] = [...(window.__jnn!.viewer as any).modelsMap.values()];
    return (await model.getItemsVolume(ids.map((id: string) => Number(id.split(':').pop())))) as number;
  }, storey.map((e: any) => e.id));
  expect(Math.abs(measured.measurements[0].value / engine - 1)).toBeLessThan(0.05);
  await expect(page.getByTestId('takeoff-label')).toContainText('m³');
  expect(await drawn()).toBe(before);

  // Floor area from the list of storeys: at least the largest slab, at most the box around them.
  await page.getByRole('radio', { name: /^(Area|Diện tích)$/ }).click();
  await page.getByTestId('takeoff-storey').selectOption({ label: clicked.storey });
  await expect(page.getByTestId('measure-item')).toHaveCount(2, { timeout: 15_000 });
  const area = (await state(page)).measurements[1];
  expect(area).toMatchObject({ tool: 'area', unit: 'm2' });
  const limits = await page.evaluate(async (name) => {
    const { viewer, getState } = window.__jnn as any;
    const slabs = getState().model.elements.filter((e: any) => e.category === 'IfcSlab' && e.storey === name);
    const boxes = [...(await viewer.getElementBoxes(slabs.map((e: any) => e.id))).values()] as { min: number[]; max: number[] }[];
    const size = (k: number) => Math.max(...boxes.map((b) => b.max[k]!)) - Math.min(...boxes.map((b) => b.min[k]!));
    return { most: size(0) * size(1), count: slabs.length };
  }, clicked.storey);
  expect(limits.count).toBeGreaterThan(0);
  expect(area.value).toBeGreaterThan(limits.most * 0.2);
  expect(area.value).toBeLessThanOrEqual(limits.most + 0.01);

  await page.getByTestId('measure-details').last().click();
  await expect(page.getByTestId('takeoff-table').last()).toContainText('Slab');
  await page.getByTestId('measure-clear-btn').click();
  await expect(page.getByTestId('takeoff-label')).toHaveCount(0);
});

test('dimensions on a plan catch edges at a right angle, and chain along one line', async ({ page }) => {
  test.setTimeout(150_000);
  // Each look at a flat view waits for a frame of the software renderer.
  const slow = { timeout: 30_000 };
  await openArch(page);
  const wall = await outerWall(page);
  await page.keyboard.press('t');
  await expect(page.getByTestId('plan-bar')).toBeVisible();
  await page.evaluate((name) => {
    const select = document.querySelector<HTMLSelectElement>('[data-testid=plan-storey]')!;
    const option = [...select.options].find((o) => o.text === name)!;
    Object.getOwnPropertyDescriptor(HTMLSelectElement.prototype, 'value')!.set!.call(select, option.value);
    select.dispatchEvent(new Event('change', { bubbles: true }));
  }, wall.storey);
  await page.waitForTimeout(800);
  // Close to the wall, so that its faces are well apart on screen.
  const [x, y, z] = [(wall.min[0]! + wall.max[0]!) / 2, wall.min[1]! + (wall.max[1]! - wall.min[1]!) * 0.3, wall.min[2]!];
  await page.evaluate(
    ([cx, cy, cz]) => {
      const v = window.__jnn!.viewer as any;
      const c = v.getCamera().value;
      v.setCamera({ ...c, target: [cx, cy, cz], position: [cx, cy, c.position[2]], viewHeight: 3 }, false);
    },
    [x, y, z],
  );
  await page.waitForTimeout(1500);

  await page.keyboard.press('m');
  await expect(page.getByTestId('dim-plane-sheet')).toBeVisible();
  const [low, high, aside] = await onPage(page, [[wall.min[0]!, y, z], [wall.max[0]!, y + 0.35, z], [x, y + 0.6, z]]);
  const mark = page.getByTestId('snap-mark');
  const hover = async (p: { x: number; y: number }, kind: string) => {
    await page.mouse.move(p.x - 3, p.y);
    await page.mouse.move(p.x, p.y);
    await expect(mark).toHaveAttribute('data-kind', kind, slow);
  };
  await hover(low!, 'nearest');
  await page.mouse.click(low!.x, low!.y);
  await expect(page.getByTestId('dimension-hint')).toContainText(/thứ hai|second/, slow);
  // Esc drops the first point and leaves the panel open.
  await page.keyboard.press('Escape');
  await expect(page.getByTestId('dimension-hint')).toContainText(/thứ nhất|first/, slow);
  await expect(page.getByTestId('measure-panel')).toBeVisible();

  await page.getByTestId('dim-chain').check();
  await hover(low!, 'nearest');
  await page.mouse.click(low!.x, low!.y);
  // Further along the wall: the dimension is still square to it.
  await hover(high!, 'perpendicular');
  await page.mouse.click(high!.x, high!.y);
  await expect(page.getByTestId('dimension-hint')).toContainText(/đặt|goes/, slow);
  await page.mouse.move(aside!.x, aside!.y);
  await expect(page.getByTestId('dimension-preview')).toBeVisible(slow);
  await page.mouse.click(aside!.x, aside!.y);
  await expect(page.getByTestId('dimension')).toHaveCount(1, slow);
  const thickness = (wall.max[0]! - wall.min[0]!) * 1000;
  const first = (await state(page)).measurements[0];
  expect(Math.abs(first.value - thickness)).toBeLessThan(1);
  await expect(page.getByTestId('dimension').locator('text')).toHaveText(String(first.value));

  // Back to the first face, on the same line.
  await page.mouse.move(low!.x - 3, low!.y);
  await page.mouse.move(low!.x, low!.y);
  await expect(mark).toBeVisible(slow);
  await page.mouse.click(low!.x, low!.y);
  await expect(page.getByTestId('dimension')).toHaveCount(2, slow);
  const [one, two] = (await state(page)).dimensions;
  expect(two.a).toEqual(one.b);
  expect(two.at).toEqual(one.at);
  await page.keyboard.press('Escape');

  // Dimensions of this storey do not show on another storey's plan.
  await page.keyboard.press('Escape');
  await expect(page.getByTestId('measure-panel')).toHaveCount(0);
  const above = await page.evaluate(() => {
    const { model } = window.__jnn!.getState() as any;
    return [...model.storeys].sort((a: any, b: any) => (b.z ?? b.elevation) - (a.z ?? a.elevation))[0].name as string;
  });
  if (above !== wall.storey) {
    await page.getByTestId('plan-storey').selectOption({ label: above });
    await expect(page.getByTestId('dimension')).toHaveCount(0, slow);
  }
});

test('a dimension in 3D gives the true length, on a plane the user picked too', async ({ page }) => {
  test.setTimeout(120_000);
  await openArch(page);
  const wall = await outerWall(page);
  await page.keyboard.press('m');

  // The face of the wall that the camera sees.
  const [face] = await onPage(page, [[wall.max[0]!, wall.min[1]! + (wall.max[1]! - wall.min[1]!) * 0.4, wall.min[2]! + 0.8]]);
  await page.getByTestId('dim-plane-pick').click();
  await page.mouse.move(face!.x - 3, face!.y);
  await page.mouse.move(face!.x, face!.y);
  await expect(page.getByTestId('work-plane')).toBeVisible({ timeout: 15_000 });
  await page.mouse.click(face!.x, face!.y);
  await expect.poll(async () => (await state(page)).dimension.plane.kind, { timeout: 15_000 }).toBe('face');
  const { plane } = (await state(page)).dimension.plane;
  plane.normal.forEach((v: number, i: number) => expect(v).toBeCloseTo([1, 0, 0][i]!, 4));

  await page.getByTestId('dim-plane-auto').click();
  const corners = [[wall.max[0]!, wall.min[1]!, wall.min[2]!], [wall.max[0]!, wall.max[1]!, wall.min[2]!]];
  const [a, b] = await onPage(page, corners);
  for (const p of [a!, b!]) {
    await page.mouse.move(p.x - 2, p.y);
    await page.mouse.move(p.x, p.y);
    await page.waitForTimeout(300);
    await page.mouse.click(p.x, p.y);
    await page.waitForTimeout(500);
  }
  await page.mouse.move(b!.x + 5, b!.y + 40);
  await page.mouse.click(b!.x + 5, b!.y + 40);
  await expect(page.getByTestId('dimension')).toHaveCount(1, { timeout: 15_000 });
  const { measurements, dimensions } = await state(page);
  const [d] = dimensions;
  expect(measurements[0].value).toBeCloseTo(Math.hypot(...d.a.map((v: number, i: number) => v - d.b[i])) * 1000, 0);
  expect(Math.abs(measurements[0].value - (wall.max[1]! - wall.min[1]!) * 1000)).toBeLessThan(1);

  // Notes are part of the picture.
  const same = await page.evaluate(async () => {
    const v = window.__jnn!.viewer as any;
    const withNotes = await v.captureScreenshot();
    const paint = v.screenshotOverlay;
    v.setScreenshotOverlay(null);
    const without = await v.captureScreenshot();
    v.setScreenshotOverlay(paint);
    return withNotes === without;
  });
  expect(same).toBe(false);
});

test('view ranges: above and below a floor, on a plan and in a view box, and the depth of a section', async ({ page }) => {
  test.setTimeout(150_000);
  await openArch(page);
  const heights = async () => {
    const { section } = await state(page);
    return [section.min[2], section.max[2]] as [number, number];
  };
  const floorOf = async (label: string) => {
    const s = (await state(page)).model.storeys.find((x: any) => x.name === label);
    return (s.z ?? s.elevation) as number;
  };

  // View box in 3D.
  await page.getByTestId('section-menu-btn').click();
  await page.getByTestId('section-menu-viewbox').click();
  const label = await page.getByTestId('section-storey').evaluate((e: HTMLSelectElement) => e.selectedOptions[0]!.text);
  const floor = await floorOf(label);
  expect(await heights()).toEqual([expect.closeTo(floor - 2, 5), expect.closeTo(floor + 2, 5)]);
  await page.getByTestId('view-box-above').click();
  expect(await heights()).toEqual([expect.closeTo(floor - 0.05, 5), expect.closeTo(floor + 2, 5)]);
  await page.getByTestId('view-box-below').click();
  expect(await heights()).toEqual([expect.closeTo(floor - 2, 5), expect.closeTo(floor + 0.05, 5)]);
  await page.getByTestId('view-box-range-above').fill('1500');
  await page.getByTestId('view-box-range-above').press('Enter');
  expect(await heights()).toEqual([expect.closeTo(floor - 2, 5), expect.closeTo(floor + 1.5, 5)]);

  // Plane with a depth: two clip planes, and the saved view keeps it.
  await page.getByTestId('section-menu-btn').click();
  await page.getByTestId('section-menu-z').click();
  await page.getByTestId('plane-above').click();
  await expect.poll(async () => (await state(page)).section).toMatchObject({ kind: 'plane', flipped: true, depth: 2 });
  const { offset } = (await state(page)).section;
  const clipped = (z: number) => page.evaluate((h) => (window.__jnn!.viewer as any).isPointClipped([0, 0, h]) as boolean, z);
  await expect.poll(() => clipped(offset + 2.5)).toBe(true);
  expect(await clipped(offset + 1)).toBe(false);
  expect(await clipped(offset - 0.5)).toBe(true);
  await page.keyboard.press('v');
  await expect.poll(async () => (await state(page)).savedViews[0]?.section?.depth).toBe(2);
  await page.getByTestId('plane-depth-input').fill('');
  await page.getByTestId('plane-depth-input').press('Enter');
  await expect.poll(() => clipped(offset + 2.5)).toBe(false);

  // Plan.
  await page.keyboard.press('t');
  await expect(page.getByTestId('plan-bar')).toBeVisible();
  const planFloor = await floorOf(await page.getByTestId('plan-storey').evaluate((e: HTMLSelectElement) => e.selectedOptions[0]!.text));
  expect(await heights()).toEqual([expect.closeTo(planFloor - 1.5, 5), expect.closeTo(planFloor + 1.2, 5)]);
  await page.getByTestId('plan-range').click();
  await page.getByTestId('plan-range-menu-below').click();
  expect(await heights()).toEqual([expect.closeTo(planFloor - 2, 5), expect.closeTo(planFloor + 0.05, 5)]);
  await page.getByTestId('plan-range-above').fill('-300');
  await page.getByTestId('plan-range-above').press('Enter');
  expect(await heights()).toEqual([expect.closeTo(planFloor - 2, 5), expect.closeTo(planFloor - 0.3, 5)]);
  // Nothing would be left between the two: the entry goes back.
  await page.getByTestId('plan-range-below').fill('200');
  await page.getByTestId('plan-range-below').press('Enter');
  await expect(page.getByTestId('plan-range-below')).toHaveValue('2000');

  // Section drawn on the plan.
  await page.getByTestId('plan-range').click();
  await page.getByTestId('plan-range-menu-default').click();
  await page.keyboard.press('s');
  const box = (await page.getByTestId('viewer-host').boundingBox())!;
  const [x, y] = [box.x + box.width / 2, box.y + box.height / 2];
  await page.mouse.click(x - 100, y);
  await page.mouse.move(x + 90, y, { steps: 3 });
  await page.mouse.click(x + 100, y);
  await expect(page.getByTestId('section-bar')).toBeVisible({ timeout: 20_000 });
  await page.getByTestId('section-view-depth').fill('2000');
  await page.getByTestId('section-view-depth').press('Enter');
  await expect.poll(async () => {
    const { section } = await state(page);
    return section.max[1] - section.min[1];
  }).toBeCloseTo(2, 6);
});
