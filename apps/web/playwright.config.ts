import { defineConfig, devices } from '@playwright/test';

// The README screenshot spec only runs when named on the command line
// (`npm run check:browser -- readme-screenshots`); workers inherit this flag.
if (process.argv.some((arg) => arg.includes('readme-screenshots'))) process.env.README_SCREENSHOTS = '1';

/**
 * Browser checks. Run them with `npm run check:browser` from the repo root: that exact command is
 * excluded from the Claude Code sandbox, so headless Chrome can start.
 */
export default defineConfig({
  testDir: './e2e',
  // *.pw.ts keeps these files out of the Vitest runner, which only picks up src/**/*.test.*.
  testMatch: '**/*.pw.ts',
  reporter: 'list',
  // At most 2 browsers at once: the default is half the CPU cores, which exhausted memory when several agents ran checks together.
  workers: 2,
  use: {
    baseURL: 'http://127.0.0.1:4310',
    screenshot: 'only-on-failure',
  },
  // The installed Google Chrome, so no Playwright browser download is needed.
  projects: [{ name: 'chrome', use: { ...devices['Desktop Chrome'], channel: 'chrome' } }],
  webServer: {
    command: 'npx vite --port 4310 --strictPort --host 127.0.0.1',
    url: 'http://127.0.0.1:4310',
    reuseExistingServer: true,
    timeout: 120_000,
  },
});
