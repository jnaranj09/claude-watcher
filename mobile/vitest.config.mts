import { defineConfig } from 'vitest/config'
import { fileURLToPath } from 'node:url'
import { join } from 'node:path'

const here = (p: string): string => fileURLToPath(new URL(p, import.meta.url))

// Node environment: the connection layer is plain TypeScript (the native module is injected), so
// no React Native runtime is needed. `zod` is aliased to this app's copy so the shared schemas and
// `frames.ts` see one zod, as Metro does (metro.config.js). The UI tests render the primitives with
// `react-test-renderer` against `src/ui/testing/reactNativeStub.tsx` (real React Native needs its
// Flow-typed preset; the sensors only read props and styles, not pixels).
// RPMS metrics (bootstrap T20): when the local gate sets METRICS_DIR, the run also writes a JUnit
// report there (tests-mobile.xml) for `metrics.py collect`. Unset (CI, `npm test`): no change.
const metricsDir = process.env.METRICS_DIR
const metricsReport = metricsDir
  ? { reporters: ['default', 'junit'], outputFile: { junit: join(metricsDir, 'tests-mobile.xml') } }
  : {}

export default defineConfig({
  esbuild: { jsx: 'automatic' },
  resolve: {
    alias: [
      { find: /^zod$/, replacement: here('./node_modules/zod/index.js') },
      { find: /^zod\/(.*)$/, replacement: here('./node_modules/zod/$1') },
      { find: /^@shared\/(.*)$/, replacement: here('../src/shared/$1') },
      { find: /^react-native$/, replacement: here('./src/ui/testing/reactNativeStub.tsx') },
      { find: /^react-native-webview$/, replacement: here('./src/ui/testing/webViewStub.tsx') },
      { find: /^expo-asset$/, replacement: here('./src/ui/testing/expoAssetStub.ts') },
      // The generated page is a Metro asset: its module id is all the code imports.
      // PNG art is a Metro asset too: its module id is all the code needs.
      { find: /^.*\.png$/, replacement: here('./src/ui/testing/htmlAssetStub.ts') },
      { find: /^.*\.html$/, replacement: here('./src/ui/testing/htmlAssetStub.ts') },
      {
        find: /^react-native-reanimated$/,
        replacement: here('./src/ui/testing/reanimatedStub.tsx')
      },
      {
        find: /^react-native-gesture-handler$/,
        replacement: here('./src/ui/testing/gestureHandlerStub.tsx')
      },
      { find: /^react-native-worklets$/, replacement: here('./src/ui/testing/workletsStub.ts') },
      { find: /^expo-haptics$/, replacement: here('./src/ui/testing/hapticsStub.ts') },
      {
        find: /^react-native-safe-area-context$/,
        replacement: here('./src/ui/testing/safeAreaStub.tsx')
      }
    ]
  },
  test: {
    name: 'mobile',
    ...metricsReport,
    environment: 'node',
    pool: 'threads',
    allowOnly: false,
    restoreMocks: true,
    include: ['src/**/*.test.{ts,tsx}', 'scripts/**/*.test.ts', 'modules/**/*.test.ts']
  }
})
