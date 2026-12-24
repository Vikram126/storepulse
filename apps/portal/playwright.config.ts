import { defineConfig } from '@playwright/test';
import { GENIE_PORT, PORT } from './e2e/people';

export default defineConfig({
  testDir: './e2e',
  outputDir: './test-results',
  use: { baseURL: `http://127.0.0.1:${PORT}`, channel: 'chrome' }, // Uses the Chrome already installed.
  webServer: {
    command: 'tsx --tsconfig ../tsconfig.server.json server.ts',
    // Not the portal's own folder, so that AppKit can't find your .env file with the real settings.
    cwd: './e2e',
    url: `http://127.0.0.1:${PORT}/health`,
    // Never reuse a server that is already there. It could be the real one.
    reuseExistingServer: false,
    env: {
      NODE_ENV: 'production',
      // The stand-in for Genie, so a call meant for Databricks never leaves this computer.
      DATABRICKS_HOST: `http://127.0.0.1:${GENIE_PORT}`,
      DATABRICKS_WORKSPACE_ID: 'local',
      DATABRICKS_GENIE_SPACE_ID: 'local-1',
    },
  },
});
