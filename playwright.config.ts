import { defineConfig } from "@playwright/test";

/**
 * Smoke tests against the production build, with a fake Supabase and fake
 * keys. Claude is never called: tests stub Step A of /api/voice in the browser.
 * Screenshots and other output go to test-results/ (gitignored).
 */
const APP_PORT = 3210;
const FAKE_SUPABASE_PORT = 54329;

const fakeEnv = {
  NEXT_PUBLIC_SUPABASE_URL: `http://127.0.0.1:${FAKE_SUPABASE_PORT}`,
  SUPABASE_SECRET_KEY: "fake-secret-key",
  ANTHROPIC_API_KEY: "fake-anthropic-key",
  EVAL_PASSWORD: "e2e-password",
  // Local servers must not go through an outbound proxy.
  NO_PROXY: "127.0.0.1,localhost",
  no_proxy: "127.0.0.1,localhost",
};

export default defineConfig({
  testDir: "tests/e2e",
  // The fake database is shared, so tests run one at a time.
  workers: 1,
  fullyParallel: false,
  retries: 0,
  reporter: [["list"]],
  use: {
    baseURL: `http://127.0.0.1:${APP_PORT}`,
    trace: "off",
  },
  projects: [
    { name: "phone-360", use: { viewport: { width: 360, height: 760 } } },
    { name: "desktop-1280", use: { viewport: { width: 1280, height: 820 } } },
  ],
  webServer: [
    {
      command: `node tests/e2e/fake-supabase.mjs ${FAKE_SUPABASE_PORT}`,
      url: `http://127.0.0.1:${FAKE_SUPABASE_PORT}/rest/v1/vendors`,
      reuseExistingServer: false,
    },
    {
      // Builds first so the tests never run against a stale build.
      command: `npx next build && npx next start -p ${APP_PORT}`,
      url: `http://127.0.0.1:${APP_PORT}/test`,
      env: fakeEnv,
      timeout: 240_000,
      reuseExistingServer: false,
    },
  ],
});
