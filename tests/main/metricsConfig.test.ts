// Invariant A3 (vitest configs) of the RPMS metrics adoption (spec 2026-12-10): with METRICS_DIR
// set, both vitest configs add a JUnit report in it (tests-desktop.xml, tests-mobile.xml);
// without it, they have no junit reporter and no outputFile.
import { describe, it, expect, afterEach, vi } from 'vitest'

interface TestConfig {
  test?: { reporters?: unknown; outputFile?: unknown }
}

const saved = process.env.METRICS_DIR

afterEach(() => {
  if (saved === undefined) delete process.env.METRICS_DIR
  else process.env.METRICS_DIR = saved
})

async function load(which: 'desktop' | 'mobile', dir: string | undefined): Promise<TestConfig> {
  if (dir === undefined) delete process.env.METRICS_DIR
  else process.env.METRICS_DIR = dir
  vi.resetModules()
  const mod =
    which === 'desktop'
      ? ((await import('../../vitest.config')) as { default: TestConfig })
      : ((await import('../../mobile/vitest.config.mts')) as { default: TestConfig })
  return mod.default
}

describe.each([
  ['desktop', 'tests-desktop.xml'],
  ['mobile', 'tests-mobile.xml']
] as const)('A3 %s vitest config', (which, file) => {
  it('adds the junit reporter and its file when METRICS_DIR is set', async () => {
    const cfg = await load(which, '/tmp/metrics-probe')
    expect(cfg.test?.reporters).toEqual(['default', 'junit'])
    expect(cfg.test?.outputFile).toEqual({ junit: `/tmp/metrics-probe/${file}` })
  })

  it('has no junit reporter and no outputFile without METRICS_DIR', async () => {
    const cfg = await load(which, undefined)
    expect(JSON.stringify(cfg.test?.reporters ?? [])).not.toContain('junit')
    expect(cfg.test?.outputFile).toBeUndefined()
  })
})
