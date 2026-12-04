// Vitest config for StrykerJS (`npm run mutate`): the node projects only. The jsdom `unit` project
// is left out on purpose (spec 2026-10-15 testing standards): slow under mutation and noisy.
// `zone-berlin` is left out too: its `env.TZ` does not reach the tests under Stryker's runner, so
// the dry run fails, and its `*.zone.test.ts` files test none of the modules Stryker mutates.
// `SOURCE_SCANS` are tests that read a command's source text: Stryker rewrites every file it
// mutates, so the literals they look for are gone and the dry run fails (a scope that holds most
// remote commands left `errorCodes.test.ts` one code). They test the text, not behaviour, so no
// mutant could be killed by them anyway. The normal `npm test` still runs them.
import { configDefaults, defineConfig } from 'vitest/config'
import base from './vitest.config'

const LEFT_OUT = new Set(['unit', 'zone-berlin'])
const SOURCE_SCANS = ['src/main/remote/commands/errorCodes.test.ts']
const projects = (base.test?.projects ?? [])
  .filter((p) => typeof p === 'object' && 'test' in p && !LEFT_OUT.has(p.test?.name ?? ''))
  .map((p) =>
    typeof p === 'object' && 'test' in p
      ? {
          ...p,
          test: {
            ...p.test,
            exclude: [...(p.test?.exclude ?? configDefaults.exclude), ...SOURCE_SCANS]
          }
        }
      : p
  )

export default defineConfig({ test: { projects } })
