const { defineConfig } = require('@playwright/test');

const PORT = 3100;

module.exports = defineConfig({
  testDir: __dirname,
  outputDir: '../test-results',
  fullyParallel: true,
  forbidOnly: !!process.env.CI,
  timeout: 90_000,
  expect: { timeout: 10_000 },
  reporter: [['list'], ['./resumen.js']],
  use: { baseURL: `http://localhost:${PORT}/`, actionTimeout: 10_000 },
  webServer: { command: 'node server.js', cwd: `${__dirname}/..`, env: { PORT: String(PORT) }, url: `http://localhost:${PORT}/` },
});
