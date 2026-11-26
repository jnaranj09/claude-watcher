import { defineConfig } from 'vitest/config'
import { fileURLToPath } from 'node:url'

const here = (p: string): string => fileURLToPath(new URL(p, import.meta.url))

// Node environment: the connection layer is plain TypeScript (the native module is injected), so
// no React Native runtime is needed. `zod` is aliased to this app's copy so the shared schemas and
// `frames.ts` see one zod, as Metro does (metro.config.js).
export default defineConfig({
  resolve: {
    alias: [
      { find: /^zod$/, replacement: here('./node_modules/zod/index.js') },
      { find: /^zod\/(.*)$/, replacement: here('./node_modules/zod/$1') },
      { find: /^@shared\/(.*)$/, replacement: here('../src/shared/$1') }
    ]
  },
  test: {
    name: 'mobile',
    environment: 'node',
    pool: 'threads',
    allowOnly: false,
    restoreMocks: true,
    include: ['src/**/*.test.ts', 'scripts/**/*.test.ts', 'modules/**/*.test.ts']
  }
})
