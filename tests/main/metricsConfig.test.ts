// Invariant A3 (vitest configs) of the RPMS metrics adoption (spec 2026-12-10): with METRICS_DIR
// set, both vitest configs add a JUnit report in it (tests-desktop.xml, tests-mobile.xml);
// without it, they have no junit reporter and no outputFile. Both configs take the choice from
// tools/gate/metricsJunit.mjs. The mobile config is checked by its text, not imported: importing it
// needs mobile/node_modules, which CI's gate job does not install (owner, 2026-12-10).
import { describe, it, expect, afterEach, vi } from 'vitest'
import { readFileSync } from 'node:fs'
import { resolve } from 'node:path'
import { metricsJunit } from '../../tools/gate/metricsJunit.mjs'

interface TestConfig {
  test?: { reporters?: unknown; outputFile?: unknown }
}

const ROOT = resolve(__dirname, '../..')
const saved = process.env.METRICS_DIR

afterEach(() => {
  if (saved === undefined) delete process.env.METRICS_DIR
  else process.env.METRICS_DIR = saved
})

describe.each(['tests-desktop.xml', 'tests-mobile.xml'])('A3 metricsJunit(%s)', (file) => {
  it('adds the junit reporter and its file when METRICS_DIR is set', () => {
    expect(metricsJunit(file, { METRICS_DIR: '/tmp/metrics-probe' })).toEqual({
      reporters: ['default', 'junit'],
      outputFile: { junit: `/tmp/metrics-probe/${file}` }
    })
  })

  it.each([{}, { METRICS_DIR: '' }])('adds nothing with env %j', (env) => {
    expect(metricsJunit(file, env)).toEqual({})
  })
})

async function desktop(dir: string | undefined): Promise<TestConfig> {
  if (dir === undefined) delete process.env.METRICS_DIR
  else process.env.METRICS_DIR = dir
  vi.resetModules()
  return ((await import('../../vitest.config')) as { default: TestConfig }).default
}

describe('A3 desktop vitest config', () => {
  it('adds the junit reporter and its file when METRICS_DIR is set', async () => {
    const cfg = await desktop('/tmp/metrics-probe')
    expect(cfg.test?.reporters).toEqual(['default', 'junit'])
    expect(cfg.test?.outputFile).toEqual({ junit: '/tmp/metrics-probe/tests-desktop.xml' })
  })

  it('has no junit reporter and no outputFile without METRICS_DIR', async () => {
    const cfg = await desktop(undefined)
    expect(JSON.stringify(cfg.test?.reporters ?? [])).not.toContain('junit')
    expect(cfg.test?.outputFile).toBeUndefined()
  })
})

describe('A3 mobile vitest config', () => {
  it("spreads metricsJunit('tests-mobile.xml') into its test block", () => {
    const text = readFileSync(resolve(ROOT, 'mobile/vitest.config.mts'), 'utf8')
    expect(text).toMatch(/^import \{ metricsJunit \} from '\.\.\/tools\/gate\/metricsJunit\.mjs'$/m)
    expect(text).toMatch(/^\s+\.\.\.metricsJunit\('tests-mobile\.xml'\),?$/m)
  })
})
