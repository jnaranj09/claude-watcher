// `sessions.launch` (spec 2026-11-25 §8) over the real remote server: the phone launches a template
// into a folder it picked from `folders.recent` or typed. T-P8: a typed path is the one exception
// to "no IPC argument ever becomes a spawn cwd", so main resolves it and checks it itself.
import { afterEach, describe, expect, it } from 'vitest'
import { makeFakeContext } from '../../api/testSupport'
import { startTestRemote, type TestRemote } from '../test/testRemote'
import type { Template } from '../../../shared/schemas/template'
import { resolveTemplatePrompt } from '../../../shared/prompt/templatePrompt'
import { promptVersion } from '../../api/templateLaunch'

const T: Template = {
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
const TP: Template = {
  ...T,
  id: 'tpp',
  initialPrompt: 'Work on $1',
  params: [{ label: 'Ticket', pattern: '[A-Z]+-\\d+', maxLength: 10 }]
}

/** The `promptVersion` the phone shows for a template (`templates.list`), with no shortcuts. */
const versionOf = (t: Template): string => promptVersion(resolveTemplatePrompt(t, []))

let rig: TestRemote | null = null
afterEach(() => rig?.stop())

const body = (over: Record<string, unknown> = {}): { body: Record<string, unknown> } => ({
  body: {
    templateId: 'tpl',
    name: 'my session',
    folder: { recent: '/work/api' },
    prompt: { kind: 'skip', promptVersion: versionOf(T) },
    ...over
  }
})

describe('sessions.launch', () => {
  it('launches the template in a recent folder, not the template folder', async () => {
    const f = makeFakeContext({ templates: [T], recentFolders: ['/work/api'] })
    rig = await startTestRemote({ context: f.ctx })
    const r = await rig.rpc('sessions.launch', body())
    expect(r).toMatchObject({ ok: true, output: { terminalId: 'term-1' } })
    expect(f.hubLaunches).toHaveLength(1)
    expect(f.hubLaunches[0]).toMatchObject({
      cwd: '/work/api',
      name: 'my session',
      templateId: 'tpl',
      flags: { model: 'opus' }
    })
  })

  it('a recent folder that is not in folders.recent is folder_not_recent, nothing launches', async () => {
    const f = makeFakeContext({ templates: [T], recentFolders: ['/work/api'] })
    rig = await startTestRemote({ context: f.ctx })
    const r = await rig.rpc('sessions.launch', body({ folder: { recent: '/etc' } }))
    expect(r).toMatchObject({ ok: false, code: 'folder_not_recent' })
    expect(f.hubLaunches).toEqual([])
  })

  it('a typed path must be absolute, exist and be a directory', async () => {
    // Relative: refused before anything is looked up.
    const relative = makeFakeContext({ templates: [T], folderExists: true })
    rig = await startTestRemote({ context: relative.ctx })
    expect(await rig.rpc('sessions.launch', body({ folder: { typed: 'work/api' } }))).toMatchObject(
      {
        ok: false,
        status: 409,
        code: 'folder_missing'
      }
    )
    expect(relative.hubLaunches).toEqual([])
    rig.stop()

    // Absolute but not an existing directory.
    const missing = makeFakeContext({ templates: [T], folderExists: false })
    rig = await startTestRemote({ context: missing.ctx })
    expect(await rig.rpc('sessions.launch', body({ folder: { typed: '/no/such' } }))).toMatchObject(
      {
        ok: false,
        code: 'folder_missing'
      }
    )
    expect(missing.hubLaunches).toEqual([])
    rig.stop()

    // Absolute, existing directory: launched in the RESOLVED path (`..` collapsed).
    const ok = makeFakeContext({ templates: [T], folderExists: true })
    rig = await startTestRemote({ context: ok.ctx })
    expect(
      await rig.rpc('sessions.launch', body({ folder: { typed: '/work/./a/../api' } }))
    ).toMatchObject({
      ok: true
    })
    expect(ok.hubLaunches[0]?.cwd).toBe('/work/api')
  })

  it('a typed path with a NUL byte is folder_missing', async () => {
    const f = makeFakeContext({ templates: [T], folderExists: true })
    rig = await startTestRemote({ context: f.ctx })
    const r = await rig.rpc('sessions.launch', body({ folder: { typed: '/work/\u0000x' } }))
    expect(r).toMatchObject({ ok: false, code: 'folder_missing' })
    expect(f.hubLaunches).toEqual([])
  })

  it('an unknown template is template_not_found', async () => {
    const f = makeFakeContext({ recentFolders: ['/work/api'] })
    rig = await startTestRemote({ context: f.ctx })
    const r = await rig.rpc('sessions.launch', body())
    expect(r).toMatchObject({ ok: false, status: 404, code: 'template_not_found' })
  })

  it('the folder must be one of the two shapes (strict)', async () => {
    const f = makeFakeContext({ templates: [T] })
    rig = await startTestRemote({ context: f.ctx })
    const r = await rig.rpc('sessions.launch', body({ folder: { recent: '/a', typed: '/b' } }))
    expect(r).toMatchObject({ ok: false, status: 400, code: 'invalid_request' })
  })

  it('fills the template prompt from args, held to the param rules', async () => {
    const f = makeFakeContext({ templates: [TP], recentFolders: ['/work/api'] })
    rig = await startTestRemote({ context: f.ctx })
    const run = (args: string[]): { kind: 'run'; args: string[]; promptVersion: string } => ({
      kind: 'run',
      args,
      promptVersion: versionOf(TP)
    })
    const bad = await rig.rpc('sessions.launch', body({ templateId: 'tpp', prompt: run(['nope']) }))
    expect(bad).toMatchObject({ ok: false, status: 400, code: 'arg_invalid', path: 'args.0' })
    expect(f.hubLaunches).toEqual([])
    const good = await rig.rpc(
      'sessions.launch',
      body({ templateId: 'tpp', prompt: run(['HT-1']) })
    )
    expect(good.ok).toBe(true)
    expect(f.hubLaunches[0]?.initialPrompt).toBe('Work on HT-1')
  })

  it('run on a template with no prompt is template_has_no_prompt (400)', async () => {
    const f = makeFakeContext({ templates: [T], recentFolders: ['/work/api'] })
    rig = await startTestRemote({ context: f.ctx })
    const r = await rig.rpc(
      'sessions.launch',
      body({ prompt: { kind: 'run', args: ['x'], promptVersion: versionOf(T) } })
    )
    expect(r).toMatchObject({ ok: false, status: 400, code: 'template_has_no_prompt' })
  })

  it('refuses with claude_version, then hooks_unavailable, before launching', async () => {
    const old = makeFakeContext({ templates: [T], recentFolders: ['/work/api'], claudeOk: false })
    rig = await startTestRemote({ context: old.ctx })
    expect(await rig.rpc('sessions.launch', body())).toMatchObject({
      ok: false,
      status: 503,
      code: 'claude_version'
    })
    rig.stop()
    const nohooks = makeFakeContext({
      templates: [T],
      recentFolders: ['/work/api'],
      hooksListening: false
    })
    rig = await startTestRemote({ context: nohooks.ctx })
    expect(await rig.rpc('sessions.launch', body())).toMatchObject({
      ok: false,
      status: 503,
      code: 'hooks_unavailable'
    })
    expect(old.hubLaunches).toEqual([])
    expect(nohooks.hubLaunches).toEqual([])
  })

  it('a template scoped to a workspace that is gone is template_workspace_gone', async () => {
    const f = makeFakeContext({
      templates: [{ ...T, workspaceId: 'ws-gone' }],
      recentFolders: ['/work/api']
    })
    rig = await startTestRemote({ context: f.ctx })
    const r = await rig.rpc('sessions.launch', body())
    expect(r).toMatchObject({ ok: false, code: 'template_workspace_gone' })
    expect(f.hubLaunches).toEqual([])
  })

  it('a folder the launch refuses at the last moment is folder_missing', async () => {
    const f = makeFakeContext({ templates: [T], recentFolders: ['/work/api'] })
    f.ctx.hub.launchAndSpawn = () => {
      throw new Error('folder_missing')
    }
    rig = await startTestRemote({ context: f.ctx })
    const r = await rig.rpc('sessions.launch', body())
    expect(r).toMatchObject({ ok: false, status: 409, code: 'folder_missing' })
  })

  it('takes the HTTP create codes: a flag in front of the prompt is arg_invalid, a too-long prompt is prompt_too_long', async () => {
    const free: Template = {
      ...TP,
      id: 'free',
      initialPrompt: '$1',
      params: [{ label: 'Any', pattern: '.+', maxLength: 200 }]
    }
    const long: Template = {
      ...TP,
      id: 'long',
      initialPrompt: `${'x'.repeat(1900)} $1`,
      params: [{ label: 'Any', pattern: '.+', maxLength: 200 }]
    }
    const f = makeFakeContext({ templates: [free, long], recentFolders: ['/work/api'] })
    rig = await startTestRemote({ context: f.ctx })
    expect(
      await rig.rpc(
        'sessions.launch',
        body({
          templateId: 'free',
          prompt: {
            kind: 'run',
            args: ['--dangerously-skip-permissions'],
            promptVersion: versionOf(free)
          }
        })
      )
    ).toMatchObject({ ok: false, code: 'arg_invalid', path: 'args' })
    expect(
      await rig.rpc(
        'sessions.launch',
        body({
          templateId: 'long',
          prompt: { kind: 'run', args: ['y'.repeat(200)], promptVersion: versionOf(long) }
        })
      )
    ).toMatchObject({ ok: false, code: 'prompt_too_long' })
    expect(f.hubLaunches).toEqual([])
  })

  it('a global template lands in the active workspace', async () => {
    const f = makeFakeContext({
      templates: [T],
      recentFolders: ['/work/api'],
      activeWorkspaceId: 'ws-active'
    })
    rig = await startTestRemote({ context: f.ctx })
    await rig.rpc('sessions.launch', body())
    expect(f.hubLaunches[0]?.workspaceId).toBe('ws-active')
  })
})

describe('sessions.launch prompt choice', () => {
  it.each([
    { label: 'run', prompt: { kind: 'run', args: ['HT-1'] } },
    { label: 'skip', prompt: { kind: 'skip' } }
  ])(
    'a template launch without promptVersion is arg_invalid at prompt.promptVersion ($label)',
    async ({ prompt }) => {
      const f = makeFakeContext({ templates: [TP], recentFolders: ['/work/api'] })
      rig = await startTestRemote({ context: f.ctx })
      const r = await rig.rpc('sessions.launch', body({ templateId: 'tpp', prompt }))
      expect(r).toMatchObject({
        ok: false,
        status: 400,
        code: 'arg_invalid',
        path: 'prompt.promptVersion'
      })
      expect(f.hubLaunches).toEqual([])
    }
  )

  it('prompt_changed (409) is checked after the folder and before the arg checks', async () => {
    const f = makeFakeContext({ templates: [TP], recentFolders: ['/work/api'] })
    rig = await startTestRemote({ context: f.ctx })
    const stale = { kind: 'run', args: ['nope'], promptVersion: versionOf(T) }
    expect(
      await rig.rpc(
        'sessions.launch',
        body({ templateId: 'tpp', folder: { recent: '/etc' }, prompt: stale })
      )
    ).toMatchObject({ ok: false, code: 'folder_not_recent' })
    expect(
      await rig.rpc('sessions.launch', body({ templateId: 'tpp', prompt: stale }))
    ).toMatchObject({ ok: false, status: 409, code: 'prompt_changed' })
    expect(f.hubLaunches).toEqual([])
  })

  it('skip with a stale promptVersion is 409 prompt_changed and nothing launches', async () => {
    const f = makeFakeContext({ templates: [TP], recentFolders: ['/work/api'] })
    rig = await startTestRemote({ context: f.ctx })
    const r = await rig.rpc(
      'sessions.launch',
      body({ templateId: 'tpp', prompt: { kind: 'skip', promptVersion: versionOf(T) } })
    )
    expect(r).toMatchObject({ ok: false, status: 409, code: 'prompt_changed' })
    expect(f.hubLaunches).toEqual([])
  })

  it('skip on a prompt template launches with no initialPrompt', async () => {
    const f = makeFakeContext({ templates: [TP], recentFolders: ['/work/api'] })
    rig = await startTestRemote({ context: f.ctx })
    const r = await rig.rpc(
      'sessions.launch',
      body({ templateId: 'tpp', prompt: { kind: 'skip', promptVersion: versionOf(TP) } })
    )
    expect(r).toMatchObject({ ok: true })
    expect(f.hubLaunches).toHaveLength(1)
    expect(f.hubLaunches[0]).not.toHaveProperty('initialPrompt')
  })

  it('a template with no prompt still launches (skip with its version)', async () => {
    const f = makeFakeContext({ templates: [T], recentFolders: ['/work/api'] })
    rig = await startTestRemote({ context: f.ctx })
    const r = await rig.rpc(
      'sessions.launch',
      body({ prompt: { kind: 'skip', promptVersion: versionOf(T) } })
    )
    expect(r).toMatchObject({ ok: true, output: { terminalId: 'term-1' } })
    expect(f.hubLaunches[0]).toMatchObject({ templateId: 'tpl' })
    expect(f.hubLaunches[0]).not.toHaveProperty('initialPrompt')
  })
})
