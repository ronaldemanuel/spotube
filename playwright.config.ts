import { defineConfig, devices } from '@playwright/test';

const PORT = 5174;

export default defineConfig({
  testDir: 'e2e',
  fullyParallel: true,
  reporter: 'list',
  use: {
    baseURL: `http://localhost:${PORT}`,
    channel: 'chrome',
    locale: 'pt-BR',
    trace: 'retain-on-failure',
  },
  projects: [
    { name: 'desktop', use: { ...devices['Desktop Chrome'], channel: 'chrome' } },
    { name: 'mobile', use: { ...devices['Pixel 7'], channel: 'chrome' } },
  ],
  webServer: {
    // Chamado direto pelo node: via `pnpm exec` o Vite sobrevive ao encerramento e a execução trava.
    command: `node node_modules/vite/bin/vite.js --port ${PORT}`,
    url: `http://localhost:${PORT}`,
    env: { VITE_GOOGLE_CLIENT_ID: 'e2e-client-id' },
    reuseExistingServer: false,
  },
});
