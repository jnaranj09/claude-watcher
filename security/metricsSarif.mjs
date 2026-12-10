// RPMS metric `sec.open_high` (bootstrap T20): the SARIF the local gate's security step leaves in
// `$METRICS_DIR` for `metrics.py collect`. It must hold what the gate judges:
//   - Semgrep and zizmor apply security/allow.json in JS after the scan (run.mjs), so the same ids
//     get a SARIF `suppressions` entry here (the collector skips suppressed results). gitleaks and
//     Trivy apply their lists at scan time (.gitleaksignore, .trivyignore): nothing to do.
//   - gitleaks SARIF carries no severity, and a result without one counts as not high. A leaked
//     secret is high, so every gitleaks result gets `level: "error"`.
//   - All or nothing: a count from a subset of the scans would read as fewer findings.
import { readdirSync, rmSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'

export const SCANS = [
  'gitleaks-history',
  'gitleaks-staged',
  'gitleaks-worktree',
  'trivy',
  'semgrep',
  'zizmor'
]

const SUPPRESSED = [{ kind: 'external', justification: 'security/allow.json' }]

const uriOf = (result) => result.locations?.[0]?.physicalLocation?.artifactLocation?.uri ?? '?'

/** The allow-list id run.mjs builds for this result, or null for a scan with no JS allow list. */
function allowId(scan, result) {
  const rule = String(result.ruleId ?? '')
  if (scan === 'semgrep') return `${rule.split('.').pop()}:${uriOf(result)}`
  if (scan === 'zizmor') {
    // zizmor scans `.github` and gives paths relative to it; run.mjs's ids start with `.github/`.
    const uri = uriOf(result)
    return `${rule.replace(/^zizmor\//, '')}:${uri.startsWith('.github/') ? uri : `.github/${uri}`}`
  }
  return null
}

/** A copy of one scan's SARIF, marked as above. The input is not changed. */
export function toMetricsSarif(scan, sarif, allowed) {
  const doc = structuredClone(sarif)
  for (const run of doc.runs ?? []) {
    for (const result of run.results ?? []) {
      if (scan.startsWith('gitleaks-')) result.level = 'error'
      const id = allowId(scan, result)
      if (id !== null && allowed.has(id)) result.suppressions = SUPPRESSED
    }
  }
  return doc
}

/**
 * Writes `sec-<scan>.sarif` per report into env.METRICS_DIR and returns the names. Without
 * METRICS_DIR: nothing. When not every scan was green: removes every `sec-*.sarif` there instead.
 * Never throws: a metrics write must not change the security step's result. On a write error it
 * removes what it wrote (all or nothing) and returns [].
 */
export function writeMetricsSarif(env, reports, allGreen) {
  const dir = env.METRICS_DIR
  if (!dir) return []
  const clear = () => {
    try {
      for (const f of readdirSync(dir))
        if (/^sec-.*\.sarif$/.test(f)) rmSync(join(dir, f), { force: true })
    } catch {
      // no run folder: nothing to clear, and the metric shows no data
    }
  }
  if (!allGreen) {
    clear()
    return []
  }
  const names = []
  try {
    for (const [scan, doc] of reports) {
      const name = `sec-${scan}.sarif`
      writeFileSync(join(dir, name), JSON.stringify(doc))
      names.push(name)
    }
  } catch {
    clear() // a partial set would count fewer findings
    return []
  }
  return names
}

/** True when every tool in `all` ran (duplicates in `tools` do not count twice) and none was red. */
export function sarifComplete(tools, all, red) {
  const ran = new Set(tools)
  return !red && all.every((t) => ran.has(t))
}

/** The parsed SARIF document, or null when the text is not JSON. */
export function parseSarifText(text) {
  try {
    return JSON.parse(text)
  } catch {
    return null // the caller turns this into a red, NOT RUN scan
  }
}
