import { defineConfig, devices } from '@playwright/test';

export default defineConfig({
  testDir: 'e2e',
  testIgnore: ['demos/**'],
  webServer: [
    { command: 'pnpm --filter playground preview --port 4173', port: 4173, reuseExistingServer: true },
    { command: 'pnpm --filter synth-keyboard preview --port 4174', port: 4174, reuseExistingServer: true },
    { command: 'pnpm --filter theremin preview --port 4175', port: 4175, reuseExistingServer: true },
  ],
  use: { baseURL: 'http://localhost:4173' },
  projects: [
    { name: 'chromium', use: { ...devices['Desktop Chrome'] } },
    { name: 'firefox', use: { ...devices['Desktop Firefox'] } },
    { name: 'webkit', use: { ...devices['Desktop Safari'] } },
  ],
});
