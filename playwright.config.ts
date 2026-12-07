import { defineConfig, devices } from "@playwright/test";

/**
 * Browser end-to-end tests (tests/e2e).
 *
 * They sign in through the real login pages with temporary test accounts
 * (qa-e2e-*@example.test) that global-setup creates in Supabase and
 * global-teardown deletes. They need NEXT_PUBLIC_SUPABASE_URL,
 * NEXT_PUBLIC_SUPABASE_ANON_KEY and SUPABASE_SERVICE_ROLE_KEY (read from
 * .env.local locally, from repository secrets in CI).
 *
 * By default they start the production build on port 3100 (`npm run build`
 * first). Set E2E_BASE_URL to test an already running site instead.
 */
const PORT = 3100;
const baseURL = process.env.E2E_BASE_URL || `http://localhost:${PORT}`;

export default defineConfig({
  testDir: "./tests/e2e",
  testMatch: /.*\.spec\.ts$/,
  fullyParallel: false,
  workers: 1,
  retries: process.env.CI ? 1 : 0,
  timeout: 90_000,
  expect: { timeout: 30_000 },
  reporter: process.env.CI ? [["list"], ["html", { open: "never" }]] : "list",
  globalSetup: "./tests/e2e/global-setup.ts",
  globalTeardown: "./tests/e2e/global-teardown.ts",
  use: {
    baseURL,
    trace: "retain-on-failure",
    screenshot: "only-on-failure",
  },
  projects: [{ name: "chromium", use: { ...devices["Desktop Chrome"] } }],
  webServer: process.env.E2E_BASE_URL
    ? undefined
    : {
        command: `npx next start -p ${PORT}`,
        url: `${baseURL}/developer/login`,
        reuseExistingServer: !process.env.CI,
        timeout: 120_000,
      },
});
