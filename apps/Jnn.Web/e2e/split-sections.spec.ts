import { expect as quick, test, type Page } from '@playwright/test';

/** The page stands still while the software renderer draws a flat view, for seconds on a busy machine. */
const expect = quick.configure({ timeout: 45_000 });

/** Two views of one model, and sections that are kept and cropped, on a real IFC. */
async function openArch(page: Page) {
  await page.getByRole('button', { name: /(Kiến trúc|Architecture) \(90 KB\)/i }).click();
  await expect(page.locator('text=Mở thành công')).toBeVisible();
  await page.waitForTimeout(800);
}

async function start(page: Page) {
  await page.setViewportSize({ width: 1000, height: 560 });
  await page.addInitScript(() => localStorage.setItem('jnn-panels', '{"explorer":false,"properties":false}'));
  await page.goto('/?debug=1');
  await expect(page.getByTestId('viewer-host')).toHaveAttribute('data-status', 'ready');
  await openArch(page);
}

const state = (page: Page, pane = 0) => page.evaluate((i) => window.__jnn!.panes[i]!.getState() as any, pane);
/** What the viewer of a view shows, not only what the app wants it to. */
const shown = (page: Page, pane: number) => page.evaluate((i) => window.__jnn!.panes[i]!.viewer!.debugState(), pane);

async function split(page: Page) {
  await page.keyboard.press('d');
  await expect.poll(() => page.evaluate(() => window.__jnn!.panes.filter((p) => p.viewer).length)).toBe(2);
}

async function drag(page: Page, testId: string, dx: number, dy: number) {
  // Once it stands still: the view may be on its way to the drawing.
  const place = async () => JSON.stringify(await page.getByTestId(testId).getByTestId(/-grip$/).boundingBox());
  let last = '';
  await expect.poll(async () => last === (last = await place()), { intervals: [250] }).toBe(true);
  const grip = JSON.parse(last) as { x: number; y: number; width: number; height: number };
  const [x, y] = [grip.x + grip.width / 2, grip.y + grip.height / 2];
  await page.mouse.move(x, y);
  await page.mouse.down();
  await page.mouse.move(x + dx / 2, y + dy / 2, { steps: 2 });
  await page.mouse.move(x + dx, y + dy, { steps: 2 });
  await page.mouse.up();
}

test('two views share the model and the selection, and nothing else', async ({ page }) => {
  test.setTimeout(150_000);
  await start(page);
  await split(page);
  const [left, right] = [await shown(page, 0), await shown(page, 1)];
  expect(right.elementCount).toBe(left.elementCount);
  expect(right.models).toEqual(left.models);

  // Selected on the left, lit up on both sides.
  const id = await page.evaluate(() => (window.__jnn!.getState() as any).model.elements.find((e: any) => e.category === 'IfcSlab').id as string);
  await page.getByTestId('pane-0').getByTestId('viewer-host').click({ position: { x: 20, y: 200 } });
  await expect(page.getByTestId('pane-0').getByTestId('pane-frame')).toHaveAttribute('data-active', 'true');
  const at = await page.evaluate(async (elementId) => {
    const v = window.__jnn!.panes[0]!.viewer as any;
    const box = [...(await v.getElementBoxes([elementId])).values()][0] as { min: number[]; max: number[] };
    v.fitToView([elementId]);
    await new Promise((r) => setTimeout(r, 1500));
    const p = v.modelToScreen([(box.min[0]! + box.max[0]!) / 2, (box.min[1]! + box.max[1]!) / 2, box.max[2]]);
    const r = document.querySelector('[data-testid=pane-0]')!.getBoundingClientRect();
    return { x: r.left + p.x, y: r.top + p.y };
  }, id);
  await page.mouse.click(at.x, at.y);
  await expect.poll(async () => (await shown(page, 0)).selected.length).toBe(1);
  await expect.poll(async () => (await shown(page, 1)).selected).toEqual((await shown(page, 0)).selected);

  // Tools work on the view last clicked.
  await page.keyboard.press('h');
  await page.keyboard.press('x');
  await page.keyboard.press('s');
  await expect.poll(async () => (await shown(page, 0)).clipPlaneCount).toBe(1);
  await expect.poll(async () => (await shown(page, 0)).xray).toBe(true);
  expect(await shown(page, 1)).toMatchObject({ clipPlaneCount: 0, xray: false });
  expect((await shown(page, 0)).visibleCount).toBe(left.elementCount - 1);
  expect((await shown(page, 1)).visibleCount).toBe(left.elementCount);

  // A file added now is in both, at the same place.
  await page.getByTestId('append-sample-struct-btn').click();
  await expect.poll(async () => (await shown(page, 1)).models!.length).toBe(2);
  expect((await shown(page, 1)).models).toEqual((await shown(page, 0)).models);

  // The left view is closed: the right one goes on as it was.
  await page.getByTestId('pane-1').getByTestId('viewer-host').click({ position: { x: 20, y: 200 } });
  await page.keyboard.press('x');
  await expect.poll(async () => (await state(page, 1)).xray).toBe(true);
  await page.getByTestId('pane-0').getByTestId('pane-close').click();
  await expect(page.getByTestId('pane-1')).toHaveCount(0);
  await expect.poll(() => page.evaluate(() => window.__jnn?.panes.length)).toBe(1);
  expect(await shown(page, 0)).toMatchObject({ clipPlaneCount: 0, xray: true });
  expect((await shown(page, 0)).models).toHaveLength(2);
});

test('a section drawn on the left plan opens on the right, can be cropped, and is there after a reload', async ({ page }) => {
  test.setTimeout(240_000);
  await start(page);
  await split(page);
  await page.getByTestId('pane-0').getByTestId('viewer-host').click({ position: { x: 20, y: 200 } });
  await page.keyboard.press('t');
  await expect(page.getByTestId('plan-bar')).toBeVisible();
  await page.waitForTimeout(500);
  await page.keyboard.press('s');
  await expect(page.getByTestId('section-line-hint')).toBeVisible();
  const box = (await page.getByTestId('pane-0').boundingBox())!;
  const [x, y] = [box.x + box.width / 2, box.y + box.height / 2];
  await page.mouse.click(x - 70, y);
  await page.mouse.move(x + 60, y, { steps: 3 });
  await page.mouse.click(x + 70, y);

  await expect(page.getByTestId('pane-1').getByTestId('section-bar')).toBeVisible();
  // The plan is still there, with the line on it.
  await expect(page.getByTestId('pane-0').getByTestId('plan-bar')).toBeVisible();
  await expect(page.getByTestId('section-mark')).toHaveCount(1);
  const drawn = await state(page, 1);
  expect(drawn.section.kind).toBe('box');

  // Pulled down from the top on the section itself.
  await expect(page.getByTestId('section-crop-top').getByTestId('section-crop-grip')).toBeVisible();
  await drag(page, 'section-crop-top', 0, 40);
  await expect.poll(async () => (await state(page, 1)).section.max[2]).toBeLessThan(drawn.section.max[2] - 0.3);
  await expect.poll(async () => (await shown(page, 1)).clipPlaneCount).toBe(6);

  // Moved on the plan: the picture on the right follows.
  const cropped = await state(page, 1);
  await drag(page, 'section-ground-bottom', 0, 25);
  await expect.poll(async () => (await state(page, 1)).section.min[1]).toBeLessThan(cropped.section.min[1] - 0.1);
  const moved = await state(page, 1);
  expect(moved.section.max[2]).toBeCloseTo(cropped.section.max[2], 6);
  expect((await state(page, 0)).plan).not.toBeNull();

  await page.reload();
  await expect(page.getByTestId('viewer-host')).toHaveAttribute('data-status', 'ready');
  await openArch(page);
  expect((await state(page)).sections).toEqual(moved.sections);
  await page.getByTestId('rail-views').click();
  await expect(page.getByTestId('section-item')).toHaveCount(1);
  await page.getByTestId('section-open').click();
  await expect.poll(async () => (await state(page)).section).toEqual(moved.section);
  await page.getByTestId('section-delete').click();
  await expect(page.getByTestId('section-item')).toHaveCount(0);
  await expect(page.getByTestId('section-bar')).toHaveCount(0);
});

test('a plan can be cropped, and shows everything again', async ({ page }) => {
  test.setTimeout(150_000);
  await start(page);
  await page.keyboard.press('t');
  await expect(page.getByTestId('plan-bar')).toBeVisible();
  await page.waitForTimeout(500);
  const whole = (await state(page)).section;
  await page.getByTestId('plan-crop-toggle').click();
  await expect(page.getByTestId('plan-crop-right').getByTestId('plan-crop-grip')).toBeVisible();
  await drag(page, 'plan-crop-right', -60, 0);
  await expect.poll(async () => (await state(page)).section.max[0]).toBeLessThan(whole.max[0] - 0.5);
  await page.getByTestId('plan-crop-reset').click();
  await expect.poll(async () => (await state(page)).section).toEqual(whole);
});
