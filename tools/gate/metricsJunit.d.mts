// Types for metricsJunit.mjs (the vitest configs and tests/main/metricsConfig.test.ts import it).
export function metricsJunit(
  file: string,
  env?: NodeJS.ProcessEnv
): { reporters?: string[]; outputFile?: { junit: string } }
