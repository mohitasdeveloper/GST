import path from 'node:path';
import { defineConfig } from 'vitest/config';

// Logic tests run in plain Node. Component tests opt in to a simulated browser with
// `// @vitest-environment jsdom` on their first line.
export default defineConfig({
  oxc: { jsx: { runtime: 'automatic' } },
  resolve: { alias: { '@': path.resolve(import.meta.dirname, 'src') } },
});
