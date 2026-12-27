import { expect as quick, test, type Page } from '@playwright/test';

/** The page stands still while the software renderer draws a flat view, for seconds on a busy machine. */
const expect = quick.configure({ timeout: 45_000 });

async function openArch(page: Page) {
  await page.getByRole('button', { name: /(Kiến trúc|Architecture) \(90 KB\)/i }).click();
  await expect(page.locator('text=Mở thành công')).toBeVisible();
  await page.waitForTimeout(800);
}

async function start(page: Page, panels = '{"explorer":false,"properties":false}', width = 1000) {
  await page.setViewportSize({ width, height: 560 });
  await page.addInitScript((p) => localStorage.setItem('jnn-panels', p), panels);
  await page.goto('/?debug=1');
  await expect(page.getByTestId('viewer-host')).toHaveAttribute('data-status', 'ready');
  await openArch(page);
}

const state = (page: Page) => page.evaluate(() => window.__jnn!.getState() as any);

/** A section through the house, drawn by hand. The sample has things standing far away from it too. */
async function drawSection(page: Page) {
  await page.keyboard.press('t');
  await expect(page.getByTestId('plan-bar')).toBeVisible();
  await page.waitForTimeout(500);
  await page.keyboard.press('s');
  await expect(page.getByTestId('section-line-hint')).toBeVisible();
  const [from, to] = await page.evaluate(() => {
    const r = document.querySelector('[data-testid=viewer-host]')!.getBoundingClientRect();
    return [[-6, 0.4, 0], [1.6, 0.4, 0]].map((p) => {
      const s = (window.__jnn!.viewer as any).modelToScreen(p);
      return { x: r.left + s.x, y: r.top + s.y };
    }) as [{ x: number; y: number }, { x: number; y: number }];
  });
  await page.mouse.click(from.x, from.y);
  await page.mouse.move(to.x - 10, to.y, { steps: 3 });
  await page.mouse.click(to.x, to.y);
  await expect(page.getByTestId('section-bar')).toBeVisible();
}

/** Pictures of the cut that are in the view now. */
const cuts = (page: Page) => page.evaluate(() => (window.__jnn!.viewer as any).cuts.object.children.length as number);

test('what a section cuts can be dimensioned and picked, and stays there while it is cropped', async ({ page }) => {
  test.setTimeout(240_000);
  await start(page);
  await drawSection(page);
  // So shallow that nothing is behind the cut: only the cut itself is there to be clicked.
  const depth = page.getByTestId('section-bar').getByRole('textbox').first();
  await depth.fill('60');
  await depth.press('Enter');
  await expect.poll(async () => (await state(page)).sections[0].depth).toBeCloseTo(0.06, 6);
  await expect.poll(() => cuts(page)).toBeGreaterThan(0);
  await page.waitForTimeout(1500);
  expect(await page.locator('[data-thatopen-logo]:visible').count()).toBe(0);

  // A drawing: dragging moves it, nothing turns it into a 3D view, and there is no cube to do so.
  await expect(page.getByTestId('viewcube-canvas')).toHaveCount(0);
  await expect(page.getByTestId('auto-rotate-btn')).toHaveCount(0);
  const view = () => page.evaluate(() => {
    const c = (window.__jnn!.viewer.getCamera() as any).value;
    const l = Math.hypot(...c.position.map((v: number, i: number) => v - c.target[i]));
    return { projection: c.projection as string, looks: c.position.map((v: number, i: number) => (v - c.target[i]) / l) as number[], at: c.target as number[] };
  });
  const [straight, host] = [await view(), (await page.getByTestId('viewer-host').boundingBox())!];
  const [mx, my] = [host.x + host.width / 2, host.y + host.height / 2];
  for (const key of ['', 'Shift']) {
    if (key) await page.keyboard.down(key);
    await page.mouse.move(mx, my);
    await page.mouse.down();
    await page.mouse.move(mx + 30, my + 15, { steps: 3 });
    await page.mouse.up();
    if (key) await page.keyboard.up(key);
  }
  await page.keyboard.press('p');
  await expect.poll(async () => Math.abs((await view()).at[0]! - straight.at[0]!)).toBeGreaterThan(0.05);
  await page.waitForTimeout(500);
  const moved = await view();
  expect(moved.projection).toBe('orthographic');
  for (let i = 0; i < 3; i++) expect(moved.looks[i]).toBeCloseTo(straight.looks[i]!, 4);

  // The longest level line of the cut that is on the screen, a little off its ends.
  const line = await page.evaluate(() => {
    const v = window.__jnn!.viewer as any;
    const r = document.querySelector('[data-testid=viewer-host]')!.getBoundingClientRect();
    const look = v.world.camera.three.getWorldDirection(v.clipPlanes[0].normal.clone());
    const front = v.cuts.entries.find((e: any) => e.plane.normal.dot(look) > 0.9);
    const inside = (p: { x: number; y: number }) => p.x > 60 && p.x < r.width - 60 && p.y > 80 && p.y < r.height - 100;
    return (front.cut.outline() as [number[], number[]][])
      .map((ends) => ({ length: Math.hypot(...ends[0].map((c, i) => c - ends[1][i]!)), ends: ends.map((p) => v.modelToScreen(p)) }))
      .filter(({ ends: [a, b] }) => Math.abs(a.y - b.y) < 0.5 && inside(a) && inside(b))
      .sort((a, b) => b.length - a.length)
      .map(({ length, ends }) => ({ length, ends: ends.map((p: any) => ({ x: r.left + p.x, y: r.top + p.y })) }))[0]!;
  });
  expect(line.length).toBeGreaterThan(0.1);

  await page.keyboard.press('m');
  await expect(page.getByTestId('dimension-hint')).toBeVisible();
  await page.getByTestId('measure-collapse-btn').click();
  for (const end of line.ends) {
    await page.mouse.move(end.x, end.y, { steps: 2 });
    await expect(page.getByTestId('snap-mark')).toHaveAttribute('data-kind', 'endpoint');
    await page.mouse.click(end.x, end.y);
    await page.waitForTimeout(400);
  }
  await page.mouse.click((line.ends[0]!.x + line.ends[1]!.x) / 2, line.ends[0]!.y - 40);
  await expect.poll(async () => (await state(page)).dimensions.length).toBe(1);
  const length = await page.evaluate(() => {
    const d = (window.__jnn!.getState() as any).dimensions[0];
    return Math.hypot(...d.a.map((c: number, i: number) => c - d.b[i]));
  });
  expect(length).toBeCloseTo(line.length, 3);

  // Without a tool a click there picks the element.
  await page.keyboard.press('m');
  await page.waitForTimeout(300);
  const on = await page.evaluate(({ x, y }) => {
    const v = window.__jnn!.viewer as any;
    for (const dy of [2, -2, 4, -4, 6, -6]) if (v.cutAt(x, y + dy)) return { x, y: y + dy };
    return null;
  }, { x: (line.ends[0]!.x + line.ends[1]!.x) / 2, y: line.ends[0]!.y });
  expect(on).not.toBeNull();
  await page.mouse.click(on!.x, on!.y);
  await expect.poll(async () => (await state(page)).selection.length).toBe(1);

  // Cropping moves the sides only: the cut is there all the time, the same one.
  const front = () => page.evaluate(() => {
    const v = window.__jnn!.viewer as any;
    const look = v.world.camera.three.getWorldDirection(v.clipPlanes[0].normal.clone());
    return (v.cuts.entries.find((e: any) => e.plane.normal.dot(look) > 0.9)?.cut.object.uuid as string) ?? null;
  });
  const before = await front();
  const uncropped = (await state(page)).section.min[0] as number;
  expect(before).not.toBeNull();
  const grip = (await page.getByTestId('section-crop-left').getByTestId('section-crop-grip').boundingBox())!;
  const [x, y] = [grip.x + grip.width / 2, grip.y + grip.height / 2];
  await page.mouse.move(x, y);
  await page.mouse.down();
  for (const dx of [8, 16, 24]) {
    await page.mouse.move(x + dx, y);
    expect(await front()).toBe(before);
  }
  await page.mouse.up();
  await expect.poll(async () => (await state(page)).section.min[0]).toBeGreaterThan(uncropped + 0.1);
  expect(await front()).toBe(before);
});

test('saved views and sections are kept in folders', async ({ page }) => {
  test.setTimeout(180_000);
  await start(page, '{"explorer":false,"properties":true}', 1280);
  await page.getByTestId('tab-views-btn').click();
  await page.getByTestId('save-view-btn').click();
  await expect(page.getByTestId('saved-view-card')).toHaveCount(1);
  await drawSection(page);
  await expect(page.getByTestId('section-item')).toHaveCount(1);

  await page.getByTestId('new-folder-btn').click();
  await page.getByTestId('folder-name-input').fill('Tầng hầm');
  await page.getByTestId('folder-name-input').press('Enter');
  const folder = page.getByTestId('view-folder').filter({ hasText: 'Tầng hầm' });
  await page.getByTestId('saved-view-card').dragTo(folder);
  await expect.poll(async () => (await state(page)).savedViews[0].folder).toBe('Tầng hầm');
  // The section is the one opened last: its folder can be chosen from a list too.
  await page.getByTestId('view-folder-select').selectOption('Tầng hầm');
  await expect.poll(async () => (await state(page)).sections[0].folder).toBe('Tầng hầm');

  await folder.hover();
  await folder.getByTestId('folder-rename').click();
  await page.getByTestId('folder-name-input').fill('P1');
  await page.getByTestId('folder-name-input').press('Enter');
  await page.reload();
  await expect(page.getByTestId('viewer-host')).toHaveAttribute('data-status', 'ready');
  await openArch(page);
  await page.getByTestId('tab-views-btn').click();
  const kept = page.getByTestId('view-folder');
  await expect(kept).toHaveCount(1);
  await expect(kept).toContainText('P1');
  await expect(kept).toContainText('2');
  await expect(page.getByTestId('saved-view-card')).toHaveCount(1);

  // Folded away, and deleted without losing what was in it.
  await kept.click({ position: { x: 60, y: 10 } });
  await expect(page.getByTestId('saved-view-card')).toHaveCount(0);
  await kept.hover();
  await kept.getByTestId('folder-delete').click();
  await expect(page.getByTestId('view-folder')).toHaveCount(0);
  await expect(page.getByTestId('saved-view-card')).toHaveCount(1);
  await expect(page.getByTestId('section-item')).toHaveCount(1);
  const s = await state(page);
  expect([s.viewFolders, s.savedViews[0].folder, s.sections[0].folder]).toEqual([[], undefined, undefined]);
});

test('a cut has the colours of the filter, and what is selected the one from the settings', async ({ page }) => {
  test.setTimeout(240_000);
  await start(page);
  await drawSection(page);
  await expect.poll(() => cuts(page)).toBeGreaterThan(0);
  // A click right after the line is taken for the second half of a double click.
  await page.waitForTimeout(1200);
  /** Colours of the cuts as they are drawn: of everything, and of what is selected. */
  const fills = (which: 'cut' | 'lit') =>
    page.evaluate((which) => {
      const found = (window.__jnn!.viewer as any).cuts.entries.flatMap((e: any) => e[which]?.object.children ?? []);
      return [...new Set<string>(found.filter((o: any) => !o.isLineSegments2).map((o: any) => `#${o.material.color.getHexString()}`))];
    }, which);
  const grey = await fills('cut');
  expect(grey).toHaveLength(1);

  await page.keyboard.press('k');
  await page.getByTestId('category-color-IfcWall').fill('#8e44ad');
  await expect.poll(async () => (await fills('cut')).sort()).toEqual([...grey, '#8e44ad'].sort());
  await page.getByTestId('color-filter-close').click();
  await expect.poll(() => fills('cut')).toEqual(grey);

  /** Colour of the selected elements as the engine has it. */
  const highlight = () =>
    page.evaluate(async () => {
      const ids = (window.__jnn!.getState() as any).selection as string[];
      const [[modelId, { model }]] = [...(window.__jnn!.viewer as any).modelsMap];
      const byte = (c: number) => Math.round((c <= 0.0031308 ? c * 12.92 : 1.055 * c ** (1 / 2.4) - 0.055) * 255);
      const looks = (await model.getHighlight(ids.map((id) => Number(id.slice(modelId.length + 1))))) as any[];
      // The project and its storeys have no shape to paint.
      const css = looks.filter(Boolean).map(({ color: { r, g, b } }) => `#${[r, g, b].map((c) => byte(c).toString(16).padStart(2, '0')).join('')}`);
      return [...new Set(css)].join();
    });
  const at = await page.evaluate(() => {
    const r = document.querySelector('[data-testid=viewer-host]')!.getBoundingClientRect();
    for (let y = r.top + 90; y < r.bottom - 110; y += 6) {
      for (let x = r.left + 60; x < r.right - 60; x += 6) if ((window.__jnn!.viewer as any).cutAt(x, y)) return { x, y };
    }
    return null;
  });
  await page.mouse.click(at!.x, at!.y);
  await expect.poll(async () => (await state(page)).selection.length).toBe(1);
  // Not under the cursor any more.
  await page.mouse.move(at!.x, 5);
  await expect.poll(highlight).toBe('#f08c2e');
  await expect.poll(() => fills('lit')).toEqual(['#f08c2e']);
  await page.getByTestId('settings-btn').click();
  await page.getByTestId('selection-color-1c7ed6').click();
  await expect(page.getByTestId('selection-color-1c7ed6')).toHaveAttribute('aria-pressed', 'true');
  await expect.poll(highlight).toBe('#1c7ed6');
  await expect.poll(() => fills('lit')).toEqual(['#1c7ed6']);
  await page.getByTestId('selection-color-other').fill('#00aa88');
  await page.getByTestId('close-settings-btn').click();
  await expect.poll(highlight).toBe('#00aa88');

  // Remembered for the next visit.
  await page.reload();
  await expect(page.getByTestId('viewer-host')).toHaveAttribute('data-status', 'ready');
  await openArch(page);
  await page.keyboard.press('Control+a');
  await expect.poll(async () => (await state(page)).selection.length).toBeGreaterThan(0);
  await expect.poll(highlight).toBe('#00aa88');
});
