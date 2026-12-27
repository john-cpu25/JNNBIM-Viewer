import { expect as quick, test, type Page } from '@playwright/test';

/** The page stands still while the software renderer draws a flat view, for seconds on a busy machine. */
const expect = quick.configure({ timeout: 45_000 });

async function start(page: Page) {
  await page.setViewportSize({ width: 1100, height: 600 });
  await page.addInitScript(() => localStorage.setItem('jnn-panels', '{"explorer":false,"properties":false}'));
  await page.goto('/?debug=1');
  await expect(page.getByTestId('viewer-host')).toHaveAttribute('data-status', 'ready');
  await page.getByRole('button', { name: /(Kiến trúc|Architecture) \(90 KB\)/i }).click();
  await expect(page.locator('text=Mở thành công')).toBeVisible();
  await page.waitForTimeout(800);
}

const state = (page: Page, pane = 0) => page.evaluate((i) => window.__jnn!.panes[i]!.getState() as any, pane);
const visible = (page: Page, pane: number) => page.evaluate((i) => (window.__jnn!.panes[i]!.viewer!.debugState() as any).visibleCount as number, pane);
const camera = (page: Page, pane = 0) =>
  page.evaluate((i) => (window.__jnn!.panes[i]!.viewer!.getCamera() as any).value as { position: number[]; projection: string }, pane);
const tab = (page: Page, kind: string, pane = 0) => page.getByTestId(`pane-${pane}`).locator(`[data-testid=view-tab][data-kind="${kind}"]`);
const front = (page: Page, pane = 0) => page.getByTestId(`pane-${pane}`).locator('[data-testid=view-tab][aria-selected=true]');

/** Draws a section through the house on the plan that is open on the left. */
async function drawSection(page: Page) {
  await page.keyboard.press('s');
  await expect(page.getByTestId('section-line-hint')).toBeVisible();
  const [from, to] = await page.evaluate(() => {
    const r = document.querySelector('[data-testid=viewer-host]')!.getBoundingClientRect();
    return [[-6, 0.4, 0], [1.6, 0.4, 0]].map((p) => {
      const s = (window.__jnn!.viewer as any).modelToScreen(p);
      return { x: r.left + s.x, y: r.top + s.y };
    });
  });
  await page.mouse.click(from!.x, from!.y);
  await page.mouse.move(to!.x - 10, to!.y, { steps: 3 });
  await page.mouse.click(to!.x, to!.y);
}

test('plans and sections open in tabs of their own, and each is found as it was left', async ({ page }) => {
  test.setTimeout(240_000);
  await start(page);
  await expect(page.getByTestId('view-tab')).toHaveCount(1);
  await page.evaluate(() => (window.__jnn!.viewer as any).setCamera({ position: [14, -16, 11], target: [-2, 0, 1], projection: 'perspective' }));
  await page.waitForTimeout(500);

  await page.keyboard.press('t');
  await expect(page.getByTestId('plan-bar')).toBeVisible();
  await expect(front(page)).toHaveAttribute('data-kind', 'plan');
  await page.waitForTimeout(800);
  await drawSection(page);
  await expect(page.getByTestId('section-bar')).toBeVisible();
  await expect(page.getByTestId('view-tab')).toHaveCount(3);

  await tab(page, '3d').click();
  await expect(page.getByTestId('viewcube-canvas')).toHaveCount(1);
  await expect
    .poll(async () => {
      const c = await camera(page);
      return c.projection === 'perspective' ? Math.hypot(...c.position.map((v, i) => v - [14, -16, 11][i]!)) : Infinity;
    })
    .toBeLessThan(0.05);
  expect((await state(page)).section).toBeNull();
  await tab(page, 'section').click();
  await expect(page.getByTestId('section-bar')).toBeVisible();
  await expect.poll(async () => (await camera(page)).projection).toBe('orthographic');

  // Its own cross goes back to the tab before it, the bar of a plan to the 3D view.
  await front(page).getByTestId('view-tab-close').click();
  await expect(page.getByTestId('view-tab')).toHaveCount(2);
  await expect(page.getByTestId('viewcube-canvas')).toHaveCount(1);
  await tab(page, 'plan').click();
  await page.getByTestId('plan-exit').click();
  await expect(page.getByTestId('view-tab')).toHaveCount(1);
  // The section itself is still there to be opened.
  await page.getByTestId('view-tab-add').click();
  await page.getByTestId('new-section-tab').click();
  await expect(page.getByTestId('section-bar')).toBeVisible();
});

test('the same section looks the same in both views, whatever is hidden next to it', async ({ page }) => {
  test.setTimeout(240_000);
  await start(page);
  await page.keyboard.press('t');
  await expect(page.getByTestId('plan-bar')).toBeVisible();
  await page.waitForTimeout(500);
  await drawSection(page);
  await expect(page.getByTestId('section-bar')).toBeVisible();

  // The button in the toolbar, for those who do not know the key.
  await page.getByTestId('pane-split').click();
  await expect.poll(() => page.evaluate(() => window.__jnn!.panes.filter((p) => p.viewer).length)).toBe(2);
  const all = await visible(page, 0);
  // Not a click in the model: on a slow machine it would clear the selection made next, moments later.
  await tab(page, '3d', 1).click();
  const id = await page.evaluate(() => (window.__jnn!.getState() as any).model.elements.find((e: any) => e.category === 'IfcSlab').id as string);
  // Again until it counts: for a second after a line is drawn, clicks are taken for its end.
  await expect
    .poll(() =>
      page.evaluate((x) => {
        (window.__jnn!.viewer as any).events.emit('pick', { result: { elementId: x, point: [0, 0, 0] }, additive: false });
        return (window.__jnn!.getState() as any).selection as string[];
      }, id),
    )
    .toEqual([id]);
  await page.getByTestId('pane-1').getByTestId('viewer-toolbar').getByRole('button', { name: /^(Cô lập|Isolate)/ }).click();
  await expect.poll(() => visible(page, 1)).toBe(1);
  // It says so, or the rest would seem to be missing.
  await expect(page.getByTestId('pane-1').getByTestId('hidden-elements')).toBeVisible();
  await expect(page.getByTestId('pane-0').getByTestId('hidden-elements')).toHaveCount(0);

  await page.getByTestId('pane-1').getByTestId('view-tab-add').click();
  await page.getByTestId('new-section-tab').click();
  await expect(page.getByTestId('pane-1').getByTestId('section-bar')).toBeVisible();
  await expect.poll(() => visible(page, 1)).toBe(all);
  await page.getByTestId('pane-1').getByTestId('viewer-toolbar').getByRole('button', { name: /^(Ẩn|Hide)/ }).click();
  await expect.poll(() => visible(page, 0)).toBe(all - 1);
  await expect.poll(() => visible(page, 1)).toBe(all - 1);
  await page.getByTestId('pane-0').getByTestId('hidden-show-all').click();
  await expect.poll(() => visible(page, 1)).toBe(all);

  // A tab dragged into the other view, and back again when that one is closed.
  await tab(page, 'plan').dragTo(tab(page, '3d', 1));
  await expect(tab(page, 'plan', 1)).toHaveAttribute('aria-selected', 'true');
  await expect(tab(page, 'plan', 0)).toHaveCount(0);
  await expect(page.getByTestId('pane-1').getByTestId('plan-bar')).toBeVisible();
  await page.getByTestId('pane-1').getByTestId('pane-close').click();
  await expect(page.getByTestId('pane-1')).toHaveCount(0);
  await expect(tab(page, 'plan')).toHaveCount(1);
  await expect(tab(page, 'section')).toHaveCount(1);
});
