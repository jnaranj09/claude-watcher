// RPMS metrics (bootstrap T20): the count reports the guard tests write for `metrics.py collect`.
// A no-op without METRICS_DIR (CI, `npm test`). A report that is not a valid count is not written,
// so the metric shows no data instead of a wrong number. Called only from a guard's real-data test.
import { writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { z } from 'zod'

export const REPORT_NAMES = ['suppressions-eslint', 'suppressions-stylelint', 'threats'] as const
export type ReportName = (typeof REPORT_NAMES)[number]
export type CountReport = { value: number; total?: number }

const CountSchema = z
  .object({ value: z.number().int().nonnegative(), total: z.number().int().optional() })
  .strict()
  .refine((r) => r.total === undefined || r.total >= r.value)

/** Writes `<METRICS_DIR>/<name>.json`; false (and nothing written) without METRICS_DIR or on a bad report. */
export function writeMetricsReport(
  name: ReportName,
  report: CountReport,
  env: NodeJS.ProcessEnv = process.env
): boolean {
  const dir = env.METRICS_DIR
  if (dir === undefined || dir === '') return false
  if (!CountSchema.safeParse(report).success) return false
  writeFileSync(join(dir, `${name}.json`), JSON.stringify(report))
  return true
}
