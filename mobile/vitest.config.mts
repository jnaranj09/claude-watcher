import { defineConfig } from 'vitest/config'
import { fileURLToPath } from 'node:url'
import { metricsJunit } from '../tools/gate/metricsJunit.mjs'

const here = (p: string): string => fileURLToPath(new URL(p, import.meta.url))

/** Built with a fixed zone: the `zone-berlin` project runs them, the default project skips them. */
const ZONE_TESTS = 'src/**/*.zone.test.{ts,tsx}'

// Node environment: the connection layer is plain TypeScript (the native module is injected), so
// no React Native runtime is needed. `zod` is aliased to this app's copy so the shared schemas and
// `frames.ts` see one zod, as Metro does (metro.config.js). The UI tests render the primitives with
// `react-test-renderer` against `src/ui/testing/reactNativeStub.tsx` (real React Native needs its
// Flow-typed preset; the sensors only read props and styles, not pixels).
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
    // RPMS metrics (bootstrap T20): a JUnit report in METRICS_DIR when the local gate sets it.
    ...metricsJunit('tests-mobile.xml'),
    // `pool`, `allowOnly` and `restoreMocks` are set in EACH project: a root-level one does not
    // reach inline projects (the root `vitest.config.ts` pattern).
    projects: [
      {
        extends: true,
        test: {
          name: 'mobile',
          environment: 'node',
          pool: 'threads',
          allowOnly: false,
          restoreMocks: true,
          include: ['src/**/*.test.{ts,tsx}', 'scripts/**/*.test.ts', 'modules/**/*.test.ts'],
          exclude: [ZONE_TESTS, '**/node_modules/**']
        }
      },
      {
        // Tests that need a clock-change zone (`*.zone.test.tsx`: the day grid near midnight). It
        // runs in `forks` with `env.TZ`: every worker thread shares the runner process's zone, so
        // a TZ set in a thread (or `env` on a threads project) never takes effect.
        extends: true,
        test: {
          name: 'zone-berlin',
          environment: 'node',
          pool: 'forks',
          allowOnly: false,
          restoreMocks: true,
          env: { TZ: 'Europe/Berlin' },
          include: [ZONE_TESTS],
          exclude: ['**/node_modules/**']
        }
      }
    ]
  }
})
