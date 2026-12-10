// Guard `drive-ipc` (spec 2026-11-25 §4, `.claude/rules/security.md`). `CH.driveFakePhoneView` lets a
// page fake the paired phone's view, so it is registered in the DRIVE and E2E profiles only, the way
// the smoke channels are registered only under `C9_SMOKE=1` (`smoke/smokeIpc.ts`). The profile is
// chosen by the `CLAUDE_WATCHER_PROFILE` environment variable, so a packaged app gets the channel
// only when a same-user process launches it with `CLAUDE_WATCHER_PROFILE=drive` or `=e2e` (the trust
// model of `C9_SMOKE`); a page cannot turn it on. Faults this catches:
//   - `registerDriveIpc` registers before (or without) its profile check, or registers the channel
//     a second time outside the gated function;
//   - `index.ts` registers it unconditionally, or with a profile other than `PROFILE.name`;
//   - the preload exposes `window.drive` outside the drive-profile check;
//   - another module reaches `testRemoteViewer` or the channel, a second way in.
import { describe, expect, it } from 'vitest'
import { join } from 'node:path'
import ts from 'typescript'
import { SRC, importSpecifiers, parseSource, sourceFiles, srcRel } from './sourceScan'

const PRELOAD_CHECK =
  "process.env['CLAUDE_WATCHER_PROFILE'] === 'drive' || process.env['CLAUDE_WATCHER_PROFILE'] === 'e2e'"

const load = (rel: string): ts.SourceFile => parseSource(join(SRC, rel))

/** Every node of the file, depth first. */
function nodes(sf: ts.SourceFile): ts.Node[] {
  const out: ts.Node[] = []
  const visit = (n: ts.Node): void => {
    out.push(n)
    ts.forEachChild(n, visit)
  }
  visit(sf)
  return out
}

const callsTo = (sf: ts.SourceFile, name: string): ts.CallExpression[] =>
  nodes(sf).filter(
    (n): n is ts.CallExpression => ts.isCallExpression(n) && n.expression.getText(sf) === name
  )

describe('drive IPC guard', () => {
  it("registerDriveIpc's first statement returns unless the profile is drive or e2e", () => {
    const sf = load('main/ipc/registerDriveIpc.ts')
    const fn = nodes(sf).find(
      (n): n is ts.FunctionDeclaration =>
        ts.isFunctionDeclaration(n) && n.name?.text === 'registerDriveIpc'
    )
    const first = fn?.body?.statements[0]
    const check = first !== undefined && ts.isIfStatement(first) ? first : null
    expect(check?.expression.getText(sf)).toBe("profile !== 'drive' && profile !== 'e2e'")
    expect(check?.thenStatement.getText(sf)).toMatch(/^return\b/)
  })

  it('every registration in registerDriveIpc.ts sits inside that function, after its profile check', () => {
    const sf = load('main/ipc/registerDriveIpc.ts')
    const fn = nodes(sf).find(
      (n): n is ts.FunctionDeclaration =>
        ts.isFunctionDeclaration(n) && n.name?.text === 'registerDriveIpc'
    )
    const gate = fn?.body?.statements[0]
    const registrations = nodes(sf).filter(
      (n) =>
        (ts.isCallExpression(n) && /\.(handle|on|once)$/.test(n.expression.getText(sf))) ||
        (ts.isIdentifier(n) && n.text === 'driveFakePhoneView')
    )
    expect(registrations.length).toBeGreaterThan(0)
    const outside = registrations.filter(
      (n) => gate === undefined || n.getStart(sf) < gate.getEnd() || n.getEnd() > (fn?.end ?? 0)
    )
    expect(outside.map((n) => n.getText(sf))).toEqual([])
  })

  it('index.ts registers it once, with the process profile name', () => {
    const sf = load('main/index.ts')
    const calls = callsTo(sf, 'registerDriveIpc')
    expect(calls).toHaveLength(1)
    expect(calls[0]?.arguments[0]?.getText(sf)).toBe('PROFILE.name')
  })

  it('the preload exposes window.drive only inside the drive-or-e2e profile check', () => {
    const sf = load('preload/index.ts')
    const exposures = callsTo(sf, 'contextBridge.exposeInMainWorld').filter(
      (c) => c.arguments[0]?.getText(sf) === "'drive'"
    )
    expect(exposures).toHaveLength(1)
    let guarded = false
    for (let n: ts.Node | undefined = exposures[0]; n !== undefined; n = n.parent) {
      if (ts.isIfStatement(n) && n.expression.getText(sf).replace(/\s+/g, ' ') === PRELOAD_CHECK) {
        guarded = true
      }
    }
    expect(guarded).toBe(true)
  })

  it('only registerDriveIpc reaches the fake viewer and the channel', () => {
    const viewerImporters: string[] = []
    const channelUsers: string[] = []
    for (const file of sourceFiles()) {
      const rel = srcRel(file)
      const sf = parseSource(file)
      if (importSpecifiers(sf).some((s) => /testRemoteViewer$/.test(s))) viewerImporters.push(rel)
      if (nodes(sf).some((n) => ts.isIdentifier(n) && n.text === 'driveFakePhoneView')) {
        channelUsers.push(rel)
      }
    }
    expect(viewerImporters).toEqual(['main/ipc/registerDriveIpc.ts'])
    expect(channelUsers).toEqual([
      'main/ipc/registerDriveIpc.ts',
      'preload/index.ts',
      'shared/ipc/contract.ts'
    ])
    // Parses every source file: ~0.5 s alone, several seconds in the full coverage run on a busy PC.
  }, 15_000)
})
