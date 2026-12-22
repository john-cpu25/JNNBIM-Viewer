import { test, expect, type Page } from '@playwright/test';
import * as path from 'path';

const sample = (name: string) => path.resolve('public/samples', name);

async function openArchAndStruct(page: Page) {
  await page.addInitScript(() => localStorage.setItem('jnn-locale', 'vi'));
  await page.goto('/?debug=1');
  await expect(page.getByTestId('viewer-host')).toHaveAttribute('data-status', 'ready', { timeout: 20_000 });
  await page.locator('input[data-testid="ifc-file-input"]').setInputFiles(sample('building-arch-2x3.ifc'));
  await expect(page.locator('text=Mở thành công')).toBeVisible({ timeout: 40_000 });
  await page.locator('input[data-testid="append-ifc-input"]').setInputFiles(sample('building-struct-2x3.ifc'));
  await expect(page.locator('text=Đã thêm mô hình')).toBeVisible({ timeout: 40_000 });
}

test('clash and rule checks use the real IFC geometry and properties', async ({ page }) => {
  test.setTimeout(90_000);
  await openArchAndStruct(page);

  // Every mesh lies inside its own element's box (library boxes are looser on sloped parts).
  const geo = await page.evaluate(async () => {
    const v = window.__jnn!.viewer as any;
    const els = (window.__jnn!.getState() as any).model.elements as { id: string }[];
    const ids = els.map((e) => e.id);
    const boxes = await v.getElementBoxes(ids);
    const meshes = await v.extractElementGeometries(ids);
    let outside = 0;
    for (const m of meshes) {
      const b = boxes.get(m.id);
      for (let i = 0; i < 3; i++) {
        outside = Math.max(outside, b.min[i] - m.box.min[i], m.box.max[i] - b.max[i]);
      }
    }
    const models = new Set(meshes.map((m: any) => m.modelId));
    return { count: meshes.length, models: models.size, distinct: new Set(meshes.map((m: any) => JSON.stringify(m.box))).size, outside };
  });
  expect(geo.models).toBe(2);
  expect(geo.count).toBeGreaterThan(20);
  expect(geo.distinct).toBeGreaterThan(20);
  expect(geo.outside).toBeLessThan(0.01);

  // Structure × Architecture finds some pairs, not every pair.
  await page.getByTestId('tab-clash-btn').click();
  await page.getByTestId('add-test-btn').click();
  await page.getByTestId('preset-btn-0').click();
  await page.getByTestId('run-test-btn').click();
  await expect(page.getByTestId('clash-results-table')).toBeVisible({ timeout: 30_000 });
  const rows = await page.locator('[data-testid^="clash-row-"]').count();
  expect(rows).toBeGreaterThan(0);

  // Only the chimney has no geometry in the architecture file (Representation = $).
  await page.getByTestId('tab-rules-btn').click();
  await page.getByTestId('run-rules-btn').click();
  await expect(page.getByTestId('stat-total-violations')).toBeVisible({ timeout: 30_000 });
  const missing = page.locator('[data-testid^="rule-issue-"]', { hasText: 'không có hình học hiển thị' });
  await expect(missing).toHaveCount(1);
  await expect(missing).toContainText('house - chimney');
});
