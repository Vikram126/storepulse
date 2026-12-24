// Changed from the Databricks AppKit template (Apache-2.0). See NOTICE.
import { defineConfig } from 'vitest/config';
import path from 'node:path';

export default defineConfig({
  test: {
    passWithNoTests: true,
    globals: true,
    environment: 'node',
    // Load graphql once. Otherwise Vitest uses its .mjs files and graphql-http its .js files.
    server: { deps: { inline: ['graphql', 'graphql-http'] } },
    exclude: ['**/e2e/**', '**/node_modules/**', '**/dist/**', '**/.databricks/**'],
  },
  resolve: {
    alias: {
      '@': path.resolve(__dirname, './client/src'),
    },
  },
});
