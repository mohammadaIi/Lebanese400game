import { defineConfig } from 'vitest/config';

// unit tests for the app's plain TypeScript (screens are checked by the end-to-end run)
export default defineConfig({ test: { include: ['src/**/*.test.ts'] } });
