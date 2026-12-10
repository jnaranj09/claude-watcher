// RPMS metrics (bootstrap T20): the vitest options that add a JUnit report for `metrics.py collect`.
// Both vitest configs (desktop, mobile) spread this into their `test` block. With METRICS_DIR set (the
// local gate), the run also writes `<METRICS_DIR>/<file>`; unset (CI, `npm test`): no change.
import { join } from 'node:path'

/** `{reporters, outputFile}` for a JUnit report named `file`, or `{}` without METRICS_DIR. */
export function metricsJunit(file, env = process.env) {
  const dir = env.METRICS_DIR
  if (!dir) return {}
  return { reporters: ['default', 'junit'], outputFile: { junit: join(dir, file) } }
}
