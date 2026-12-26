import { defineConfig, devices } from '@playwright/test';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

const url = 'http://127.0.0.1:3319';
export default defineConfig({
  testDir: './e2e',
  // Provider settings are shared by all sessions on this test server.
  workers: 1,
  timeout: 45_000,
  expect: { timeout: 12_000 },
  use: { baseURL: url },
  projects: [
    { name: 'desktop', use: { ...devices['Desktop Chrome'] } },
    { name: 'mobile', use: { ...devices['Pixel 7'], defaultBrowserType: 'chromium' } },
  ],
  webServer: {
    command: 'npm run dev -- --port 3319', url,
    env: { COUNCIL_DEMO: '1', COUNCIL_DATA_DIR: join(tmpdir(), `finaldiscussion-e2e-${process.pid}`), OPENAI_API_KEY: '', ANTHROPIC_API_KEY: '', OPENROUTER_API_KEY: '', DEEPSEEK_API_KEY: '' },
    reuseExistingServer: false,
  },
});
