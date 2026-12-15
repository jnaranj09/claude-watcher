// `sessions.launch` from the workspace the phone shows, and with no template (the desktop's folder
// pick). The card lands in the shown workspace; a template scoped to another workspace is refused.
import { afterEach, describe, expect, it } from 'vitest'
import { makeFakeContext } from '../../api/testSupport'
import { startTestRemote, type TestRemote } from '../test/testRemote'
import type { Template } from '../../../shared/schemas/template'
import type { Workspace } from '../../../shared/schemas/workspace'
import { resolveTemplatePrompt } from '../../../shared/prompt/templatePrompt'
import { promptVersion } from '../../api/templateLaunch'

const A: Workspace = { id: 'ws-a', name: 'A', color: 'slate', defaultCwd: null }
const B: Workspace = { id: 'ws-b', name: 'B', color: 'blue', defaultCwd: null }
const GLOBAL: Template = {
  id: 'tpl',
  name: 'api',
  cwd: '/template/folder',
  model: 'opus',
  permissionMode: null,
  effort: null,
  workspaceId: null,
  promptShortcutId: null,
  initialPrompt: null,
  params: [],
  favorite: false
}
const IN_A: Template = { ...GLOBAL, id: 'tpl-a', workspaceId: 'ws-a' }
/** A template launch's skip, with the version the phone showed (both templates have no prompt). */
const SKIP_SHOWN = { kind: 'skip', promptVersion: promptVersion(resolveTemplatePrompt(GLOBAL, [])) }

let rig: TestRemote | null = null
afterEach(() => rig?.stop())

const setup = async (): Promise<{ f: ReturnType<typeof makeFakeContext>; remote: TestRemote }> => {
  const f = makeFakeContext({
    templates: [GLOBAL, IN_A],
    workspaces: [A, B],
    recentFolders: ['/work/api'],
    activeWorkspaceId: 'ws-a'
  })
  rig = await startTestRemote({ context: f.ctx })
  return { f, remote: rig }
}
const body = (over: Record<string, unknown>): { body: Record<string, unknown> } => ({
  body: { name: 'my session', folder: { recent: '/work/api' }, prompt: { kind: 'skip' }, ...over }
})

describe('sessions.launch in the shown workspace', () => {
  it('a global template lands in the workspace the phone shows, not the active one', async () => {
    const { f, remote } = await setup()
    await remote.rpc(
      'sessions.launch',
      body({ templateId: 'tpl', workspaceId: 'ws-b', prompt: SKIP_SHOWN })
    )
    expect(f.hubLaunches[0]?.workspaceId).toBe('ws-b')
  })

  it("another workspace's template is template_not_found, nothing launches", async () => {
    const { f, remote } = await setup()
    const r = await remote.rpc(
      'sessions.launch',
      body({ templateId: 'tpl-a', workspaceId: 'ws-b', prompt: SKIP_SHOWN })
    )
    expect(r).toMatchObject({ ok: false, code: 'template_not_found' })
    expect(f.hubLaunches).toEqual([])
  })

  it('an unknown workspace is workspace_not_found, nothing launches', async () => {
    const { f, remote } = await setup()
    const r = await remote.rpc(
      'sessions.launch',
      body({ templateId: 'tpl', workspaceId: 'ws-x', prompt: SKIP_SHOWN })
    )
    expect(r).toMatchObject({ ok: false, code: 'workspace_not_found' })
    expect(f.hubLaunches).toEqual([])
  })
})

describe('sessions.launch with no template', () => {
  it('launches a plain claude in the folder, in the shown workspace', async () => {
    const { f, remote } = await setup()
    const r = await remote.rpc('sessions.launch', body({ workspaceId: 'ws-b' }))
    expect(r).toMatchObject({ ok: true, output: { terminalId: 'term-1' } })
    expect(f.hubLaunches).toEqual([{ cwd: '/work/api', name: 'my session', workspaceId: 'ws-b' }])
  })

  it('a plain launch with run is arg_invalid path prompt, nothing launches', async () => {
    const { f, remote } = await setup()
    const r = await remote.rpc(
      'sessions.launch',
      body({ workspaceId: 'ws-b', prompt: { kind: 'run', args: ['x'] } })
    )
    expect(r).toMatchObject({ ok: false, code: 'arg_invalid', path: 'prompt' })
    expect(f.hubLaunches).toEqual([])
  })

  it('still checks the folder: one not in folders.recent is folder_not_recent', async () => {
    const { f, remote } = await setup()
    const r = await remote.rpc('sessions.launch', body({ folder: { recent: '/etc' } }))
    expect(r).toMatchObject({ ok: false, code: 'folder_not_recent' })
    expect(f.hubLaunches).toEqual([])
  })
})
