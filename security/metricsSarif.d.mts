// Types for metricsSarif.mjs (tests/main/securityMetrics.test.ts imports it).
export const SCANS: readonly string[]
export function toMetricsSarif(scan: string, sarif: unknown, allowed: Set<string>): unknown
export function writeMetricsSarif(
  env: NodeJS.ProcessEnv,
  reports: Map<string, unknown>,
  allGreen: boolean
): string[]
export function sarifComplete(
  tools: readonly string[],
  all: readonly string[],
  red: boolean
): boolean
export function parseSarifText(text: string): unknown
