import { defineConfig } from '@playwright/test'
export default defineConfig({
  testDir: './e2e',
  workers: 1,
  use: {
    baseURL: 'http://127.0.0.1:18177',
    launchOptions: { executablePath: process.env.CHROMIUM_PATH || undefined },
  },
  webServer: [
    { command: 'node scripts/serve.js', env: { PORT: '18177' }, url: 'http://127.0.0.1:18177' },
    {
      command: 'node node_modules/@foundry-rs/anvil/bin.mjs --silent --port 18549 --host 127.0.0.1',
      port: 18549,
    },
  ],
})
