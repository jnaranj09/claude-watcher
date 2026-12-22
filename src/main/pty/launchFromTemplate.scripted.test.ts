// Scripted sessions (ADR 0005, F18 Task 6): a template's `scripted` / `canSend` ride the launch
// request into the durable launch override, the card, and every spawn of that terminal. Absent
// on the template ⇒ absent everywhere (one "off" form).
import { describe, expect, it } from 'vitest'
import type { Template } from '../../shared/schemas/template'
import { resolveTemplateLaunch } from './launchFromTemplate'
import { createLaunchService, type LaunchService, type MintedLaunchSpawn } from './launchSession'
import { createLaunchedSet } from './launchedSet'
import { buildLaunchedSession } from './launchSynthesis'

const BASE: Template = {
  id: 'tpl',
  name: 'orchestrated',
  cwd: '/work/proj',
  model: null,
  permissionMode: null,
  effort: null,
  workspaceId: null,
  initialPrompt: null,
  params: [],
  promptShortcutId: null,
  favorite: false
}
const SCRIPTED: Template = { ...BASE, scripted: true, canSend: true }

const storeOf = (template: Template): { get: (id: string) => Template | null } => ({
  get: (id) => (id === template.id ? template : null)
})

describe('resolveTemplateLaunch carries the template flags', () => {
  it.each([
    { door: 'desktop (template folder)', cwd: undefined },
    { door: 'phone (folder override)', cwd: '/work/phone' }
  ])('$door: a scripted template launches with both flags', ({ cwd }) => {
    const req = resolveTemplateLaunch(storeOf(SCRIPTED), { templateId: 'tpl', name: 'n' }, cwd)
    expect(req).toMatchObject({ scripted: true, canSend: true })
  })

  it.each([
    { door: 'desktop (template folder)', cwd: undefined },
    { door: 'phone (folder override)', cwd: '/work/phone' }
  ])('$door: a plain template launches with neither key', ({ cwd }) => {
    const req = resolveTemplateLaunch(storeOf(BASE), { templateId: 'tpl', name: 'n' }, cwd)
    expect(req).not.toHaveProperty('scripted')
    expect(req).not.toHaveProperty('canSend')
  })
})

function service(): {
  svc: ReturnType<typeof createLaunchService>
  canSends: boolean[]
} {
  const canSends: boolean[] = []
  let n = 0
  const svc = createLaunchService({
    launchedSet: createLaunchedSet(),
    isDirectory: () => true,
    spawn: (_id, _name, _flags, _prompt, _resume, _goal, _prev, _launch, canSend) => {
      canSends.push(canSend)
      return { file: '/bin/true' }
    },
    newTerminalId: () => 'term-1',
    newSessionId: () => `sess-${++n}`
  })
  return { svc, canSends }
}

describe('the launch override keeps the flags on every spawn', () => {
  it('a scripted launch: the override holds both, first spawn and Reopen get canSend', () => {
    const { svc, canSends } = service()
    const { terminalId } = svc.launch({ cwd: '/w', name: 'n', scripted: true, canSend: true })
    expect(svc.peekSpawnOverride(terminalId)).toMatchObject({ scripted: true, canSend: true })
    svc.mintSpawn(terminalId)
    svc.mintSpawn(terminalId) // a Reopen of the dead pane
    expect(canSends).toEqual([true, true])
  })

  it('a plain launch: no key on the override, every spawn gets canSend false', () => {
    const { svc, canSends } = service()
    const { terminalId } = svc.launch({ cwd: '/w', name: 'n' })
    const override = svc.peekSpawnOverride(terminalId)
    expect(override).not.toHaveProperty('scripted')
    expect(override).not.toHaveProperty('canSend')
    svc.mintSpawn(terminalId)
    svc.mintSpawn(terminalId)
    expect(canSends).toEqual([false, false])
  })

  it('canSendFor answers for the id the terminal last ran, across a rebind and an unbind', () => {
    const { svc } = service()
    const { terminalId } = svc.launch({ cwd: '/w', name: 'n', canSend: true })
    svc.mintSpawn(terminalId)
    expect(svc.canSendFor('sess-1')).toBe(true)
    svc.rebind(terminalId, 'sess-cleared')
    expect(svc.canSendFor('sess-cleared')).toBe(true)
    expect(svc.canSendFor('sess-1')).toBe(false)
    // The pty exit unbinds BEFORE the archive asks: the answer must survive it.
    svc.unbind(terminalId)
    expect(svc.canSendFor('sess-cleared')).toBe(true)
  })

  it('canSendFor is false for a launch without the flag and for an unknown id', () => {
    const { svc } = service()
    const { terminalId } = svc.launch({ cwd: '/w', name: 'n', scripted: true })
    svc.mintSpawn(terminalId)
    expect(svc.canSendFor('sess-1')).toBe(false)
    expect(svc.canSendFor('nobody')).toBe(false)
  })
})

/** The first spawn of a launch; a launch terminal always mints. */
function mint(svc: LaunchService, terminalId: string): MintedLaunchSpawn {
  const minted = svc.mintSpawn(terminalId)
  if (minted === null) throw new Error('no launch recipe')
  return minted
}

describe('buildLaunchedSession stamps scripted from the override', () => {
  it('a scripted launch is born scripted', () => {
    const { svc } = service()
    const { terminalId } = svc.launch({ cwd: '/w', name: 'n', scripted: true })
    expect(buildLaunchedSession(mint(svc, terminalId), 1, 'ws', []).scripted).toBe(true)
  })

  it('a plain launch has no scripted key on its card', () => {
    const { svc } = service()
    const { terminalId } = svc.launch({ cwd: '/w', name: 'n' })
    expect(buildLaunchedSession(mint(svc, terminalId), 1, 'ws', [])).not.toHaveProperty('scripted')
  })
})
