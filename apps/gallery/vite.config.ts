// Changed from the Databricks AppKit template (Apache-2.0). See NOTICE.
import tailwindcss from '@tailwindcss/vite';
import react from '@vitejs/plugin-react';
import { defineConfig } from 'vitest/config';

export default defineConfig({
  // Relative links, so the site also works from a subfolder such as GitHub Pages.
  base: './',
  plugins: [react(), tailwindcss()],
  test: { environment: 'jsdom', setupFiles: '../../packages/ui/test/setup.ts' },
});
