import { defineConfig, devices } from '@playwright/test';

/**
 * Browser tests run against the production build (`vite preview`).
 * SwiftShader flags give headless Chromium a software WebGL2 context on CI
 * machines without a GPU.
 */
export default defineConfig({
  testDir: './e2e',
  timeout: 60_000,
  // Retry once on CI for heavy-load WebGL / SwiftShader tests (e.g. T08 section, B2 load)
  retries: process.env.CI ? 1 : 0,
  workers: process.env.CI ? 2 : 3,
  fullyParallel: true,
  // On GitHub a failed test is also named on the run's page, which needs no sign-in to read.
  reporter: process.env.CI ? [['list'], ['github']] : [['list']],
  use: {
    baseURL: 'http://localhost:4173',
    trace: 'retain-on-failure',
    // Tự xoay (v0.6.0) mặc định bật khi không giảm chuyển động. Test cũ cần camera đứng yên,
    // nên mặc định giả lập giảm chuyển động → tự xoay tắt. Test tự xoay tự bật lại.
    reducedMotion: 'reduce',
    launchOptions: { args: ['--use-angle=swiftshader', '--enable-unsafe-swiftshader', '--ignore-gpu-blocklist'] },
  },
  projects: [
    { name: 'desktop', use: { ...devices['Desktop Chrome'], viewport: { width: 1440, height: 900 } }, testIgnore: /mobile\.spec\.ts/ },
    { name: 'mobile', use: { ...devices['Pixel 7'] }, testMatch: /mobile\.spec\.ts/ },
  ],
  webServer: {
    command: 'npm run preview',
    url: 'http://localhost:4173',
    reuseExistingServer: true,
    timeout: 30_000,
  },
});
