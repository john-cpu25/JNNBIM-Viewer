import { expect, test, type Page } from '@playwright/test';

/** v0.6.0 — điều hướng "Tiêu chuẩn", chạy trên adapter That Open (/?debug=1 + mẫu Kiến trúc). */

async function loadArch(page: Page) {
  await expect(page.getByTestId('viewer-host')).toHaveAttribute('data-status', 'ready', { timeout: 20_000 });
  const archBtn = page.getByRole('button', { name: /(Kiến trúc|Architecture) \(90 KB\)/i });
  await expect(archBtn).toBeVisible();
  await archBtn.click();
  await expect(page.getByText('Mở file IFC để bắt đầu')).not.toBeVisible({ timeout: 50_000 });
  await expect(page.locator('text=Mở thành công')).toBeVisible({ timeout: 50_000 });
  await page.waitForTimeout(800);
}

const azimuth = (page: Page) =>
  page.evaluate(() => (window.__jnn!.viewer as any).world.camera.controls.azimuthAngle as number);

const camera = (page: Page) =>
  page.evaluate(() => {
    const c = (window.__jnn!.viewer as any).world.camera.controls;
    const t = c.getTarget({ x: 0, y: 0, z: 0 });
    const p = c.getPosition({ x: 0, y: 0, z: 0 });
    return { target: [t.x, t.y, t.z], position: [p.x, p.y, p.z], distance: c.distance as number, az: c.azimuthAngle as number };
  });

const dist3 = (a: number[], b: number[]) => Math.hypot(a[0]! - b[0]!, a[1]! - b[1]!, a[2]! - b[2]!);

async function canvasBox(page: Page) {
  const canvas = page.getByTestId('viewer-host').locator('canvas').first();
  await expect(canvas).toBeVisible();
  return (await canvas.boundingBox())!;
}

/** Chờ camera đứng yên (hết quán tính / animation fit sau khi tải). */
async function settle(page: Page, ms = 900) {
  await page.waitForTimeout(ms);
  await waitStill(page);
}

/** Đợi tới khi vị trí camera không đổi trong 400 ms. */
async function waitStill(page: Page) {
  await expect
    .poll(
      async () => {
        const a = await camera(page);
        await page.waitForTimeout(400);
        const b = await camera(page);
        return dist3(a.position, b.position) + Math.abs(a.az - b.az);
      },
      { timeout: 15_000, intervals: [100] },
    )
    .toBeLessThan(1e-5);
}

test('mô hình đứng yên sau khi mở, kể cả máy từng bật tự xoay ở bản cũ', async ({ page }) => {
  test.setTimeout(90_000);
  await page.emulateMedia({ reducedMotion: 'no-preference' });
  await page.addInitScript(() => localStorage.setItem('jnn-auto-rotate', 'on'));
  await page.goto('/?debug=1');
  await loadArch(page);
  await expect(page.getByRole('button', { name: /^(Dừng xoay|Xoay|Stop rotation|Rotate)$/ })).toHaveCount(0);
  await waitStill(page);
  const before = await azimuth(page);
  await page.waitForTimeout(2000);
  expect(Math.abs((await azimuth(page)) - before)).toBeLessThan(1e-4);
});

test.describe('v0.6.0 Chuột preset Tiêu chuẩn', () => {
  test.beforeEach(async ({ page }) => {
    await page.addInitScript(() =>
      localStorage.setItem(
        'jnn-nav-settings',
        JSON.stringify({ preset: 'standard', rotateSpeed: 0.4, zoomSpeed: 1, orbitAroundCursor: true, orbitAroundSelection: true, showPivot: true, version: 3 }),
      ),
    );
    await page.goto('/?debug=1');
    await loadArch(page);
    expect(await page.evaluate(() => (window.__jnn!.getState() as any).navigation.preset)).toBe('standard');
    await waitStill(page);
  });

  test('kéo trái: xoay quanh tâm màn hình (target không đổi), không hiện chấm pivot — kể cả bấm ở góc', async ({ page }) => {
    const box = await canvasBox(page);
    for (const [fx, fy] of [
      [0.5, 0.5],
      [0.12, 0.15],
    ] as const) {
      const x = box.x + box.width * fx;
      const y = box.y + box.height * fy;
      const before = await camera(page);
      await page.mouse.move(x, y);
      await page.mouse.down({ button: 'left' });
      await page.mouse.move(x + 120, y + 40, { steps: 8 });
      const pivotVisible = await page.evaluate(() => !!(window.__jnn!.viewer as any).pivotMesh?.visible);
      await page.mouse.up({ button: 'left' });
      await settle(page);
      const after = await camera(page);
      expect(pivotVisible).toBe(false);
      expect(dist3(after.target, before.target)).toBeLessThan(1e-3);
      expect(dist3(after.position, before.position)).toBeGreaterThan(0.05);
      expect(Math.abs(after.distance - before.distance)).toBeLessThan(1e-3);
    }
  });

  test('kéo chuột giữa và chuột phải: pan (target dịch, góc xoay giữ nguyên)', async ({ page }) => {
    const box = await canvasBox(page);
    const cx = box.x + box.width / 2;
    const cy = box.y + box.height / 2;
    for (const button of ['middle', 'right'] as const) {
      const before = await camera(page);
      await page.mouse.move(cx, cy);
      await page.mouse.down({ button });
      await page.mouse.move(cx + 100, cy + 50, { steps: 8 });
      await page.mouse.up({ button });
      await settle(page);
      const after = await camera(page);
      expect(dist3(after.target, before.target), button).toBeGreaterThan(0.05);
      expect(Math.abs(after.az - before.az), button).toBeLessThan(5e-3);
    }
  });

  test('cuộn ở góc màn hình: zoom vào giữa (target không đổi), khoảng cách giảm', async ({ page }) => {
    const box = await canvasBox(page);
    const before = await camera(page);
    await page.mouse.move(box.x + box.width * 0.1, box.y + box.height * 0.15);
    await page.mouse.wheel(0, -400);
    await settle(page, 1200);
    const after = await camera(page);
    expect(after.distance).toBeLessThan(before.distance - 0.01);
    expect(dist3(after.target, before.target)).toBeLessThan(1e-3);
  });

  test('Ctrl + kéo trái: kéo khung chọn, camera không xoay', async ({ page }) => {
    const box = await canvasBox(page);
    const before = await camera(page);
    // Kéo từ phải sang trái (crossing). Tránh góc trên phải (ViewCube).
    const x0 = box.x + box.width * 0.7;
    const y0 = box.y + box.height * 0.8;
    await page.keyboard.down('Control');
    await page.mouse.move(x0, y0);
    await page.mouse.down({ button: 'left' });
    await page.mouse.move(box.x + box.width * 0.15, box.y + box.height * 0.3, { steps: 10 });
    await page.mouse.up({ button: 'left' });
    await page.keyboard.up('Control');
    await settle(page, 600);
    const after = await camera(page);
    expect(dist3(after.position, before.position)).toBeLessThan(1e-3);
    await expect
      .poll(async () => (await page.evaluate(() => window.__jnn!.viewer.debugState())).selected.length, { timeout: 10_000 })
      .toBeGreaterThan(0);
  });
});

test.describe('v0.6.0 Chuyển đổi cài đặt cũ', () => {
  test('preset revit đã lưu từ bản cũ (không có version) → autodesk; chọn lại Revit thì giữ', async ({ page }) => {
    await page.addInitScript(() => {
      if (!sessionStorage.getItem('seeded')) {
        sessionStorage.setItem('seeded', '1');
        localStorage.setItem(
          'jnn-nav-settings',
          JSON.stringify({
            preset: 'revit',
            rotateSpeed: 0.7,
            zoomSpeed: 1.0,
            orbitAroundCursor: true,
            orbitAroundSelection: true,
            showPivot: true,
          }),
        );
      }
    });
    await page.goto('/?debug=1');
    await expect(page.getByTestId('viewer-host')).toHaveAttribute('data-status', 'ready', { timeout: 20_000 });
    const nav = await page.evaluate(() => (window.__jnn!.getState() as any).navigation);
    expect(nav.preset).toBe('autodesk');
    expect(nav.rotateSpeed).toBe(0.7);
    const saved = await page.evaluate(() => JSON.parse(localStorage.getItem('jnn-nav-settings') || '{}'));
    expect(saved.version).toBe(3);
    expect(saved.preset).toBe('autodesk');

    // Người dùng chọn lại Revit → sau khi tải lại vẫn là Revit
    await page.getByTestId('settings-btn').click();
    await page.getByTestId('nav-preset-select').selectOption('revit');
    await page.getByTestId('close-settings-btn').click();
    await page.reload();
    await expect(page.getByTestId('viewer-host')).toHaveAttribute('data-status', 'ready', { timeout: 20_000 });
    expect(await page.evaluate(() => (window.__jnn!.getState() as any).navigation.preset)).toBe('revit');
  });
});
