import { describe, it, expect, vi } from 'vitest'
import { handleLaunchFromTemplate, launchFromTemplateRequest } from './launchFromTemplateIpc'
import { TEMPLATE_ERROR } from '../persistence/templates'
import type { Template } from '../../shared/schemas/template'

const FREE = { label: 'Value', pattern: null, maxLength: 200 }

const BASE: Template = {
  id: 'tpl',
  name: 'api',
  cwd: '/w',
  model: null,
  permissionMode: null,
  effort: null,
  workspaceId: null,
  initialPrompt: null,
  params: [],
  promptShortcutId: null,
  favorite: false
}

const WITH_PROMPT: Template = { ...BASE, initialPrompt: 'fix $1', params: [FREE] }
const BROKEN: Template = { ...BASE, promptShortcutId: 'gone' }

function deps(template: Template | null): Parameters<typeof handleLaunchFromTemplate>[1] {
  return {
    templates: {
      get: vi.fn((id: string) => (template !== null && id === template.id ? template : null))
    },
    shortcuts: { list: () => [] }
  }
}

const arg = (prompt: unknown): unknown => ({ templateId: 'tpl', name: 'n', prompt })

describe('handleLaunchFromTemplate — the desktop door', () => {
  it('a bad prompt shape throws before the store is read', () => {
    const d = deps(WITH_PROMPT)
    expect(() => handleLaunchFromTemplate(arg({ kind: 'run' }), d)).toThrow()
    expect(() => handleLaunchFromTemplate({ templateId: 'tpl', name: 'n' }, d)).toThrow()
    expect(d.templates.get).not.toHaveBeenCalled()
  })
  it('an unknown template is template_not_found', () => {
    expect(() => handleLaunchFromTemplate(arg({ kind: 'skip' }), deps(null))).toThrow(
      TEMPLATE_ERROR.notFound
    )
  })
  it('skip on a prompt template → initialPrompt null', () => {
    const req = handleLaunchFromTemplate(arg({ kind: 'skip' }), deps(WITH_PROMPT))
    expect(req.initialPrompt).toBeNull()
    expect(req.templateId).toBe('tpl')
  })
  it('run → the expanded prompt', () => {
    const req = handleLaunchFromTemplate(arg({ kind: 'run', args: ['bug'] }), deps(WITH_PROMPT))
    expect(req.initialPrompt).toBe('fix bug')
  })
  it('a template with no prompt launches with skip', () => {
    const req = handleLaunchFromTemplate(arg({ kind: 'skip' }), deps(BASE))
    expect(req.initialPrompt).toBeNull()
    expect(req.cwd).toBe('/w')
  })
  it.each([
    ['template_has_no_prompt', BASE, { kind: 'run', args: [] }],
    ['template_prompt_broken', BROKEN, { kind: 'run', args: [] }],
    ['arg_invalid', WITH_PROMPT, { kind: 'run', args: [] }],
    [
      'prompt_too_long',
      { ...WITH_PROMPT, initialPrompt: 'x'.repeat(20000) + ' $1' },
      { kind: 'run', args: ['a'] }
    ]
  ])('%s rejects with an Error whose message is exactly the code', (code, template, prompt) => {
    let caught: unknown
    try {
      handleLaunchFromTemplate(arg(prompt), deps(template))
    } catch (e) {
      caught = e
    }
    expect(caught).toBeInstanceOf(Error)
    expect((caught as Error).message).toBe(code)
  })
})

describe('launchFromTemplateRequest — the door order', () => {
  const door = (
    template: Template,
    allowsLaunch: boolean
  ): {
    launchAndSpawn: ReturnType<typeof vi.fn>
    deps: Parameters<typeof launchFromTemplateRequest>[1]
  } => {
    const launchAndSpawn = vi.fn(() => ({ terminalId: 'term-1', workspaceId: 'default' }))
    return {
      launchAndSpawn,
      deps: {
        ...deps(template),
        inApp: { allowsLaunch: () => allowsLaunch, log: vi.fn() },
        launchAndSpawn
      }
    }
  }

  it('an old claude with a broken prompt throws the plan code, not claude_version, and never spawns', () => {
    const { deps: d, launchAndSpawn } = door(BROKEN, false)
    expect(() => launchFromTemplateRequest(arg({ kind: 'run', args: [] }), d)).toThrow(
      /^template_prompt_broken$/
    )
    expect(launchAndSpawn).not.toHaveBeenCalled()
  })

  it('an old claude with a good plan throws claude_version and never spawns', () => {
    const { deps: d, launchAndSpawn } = door(WITH_PROMPT, false)
    expect(() => launchFromTemplateRequest(arg({ kind: 'run', args: ['bug'] }), d)).toThrow(
      /^claude_version$/
    )
    expect(launchAndSpawn).not.toHaveBeenCalled()
  })

  it('a good plan on an allowed claude spawns the planned request and answers its ids', () => {
    const { deps: d, launchAndSpawn } = door(WITH_PROMPT, true)
    expect(launchFromTemplateRequest(arg({ kind: 'run', args: ['bug'] }), d)).toEqual({
      terminalId: 'term-1',
      workspaceId: 'default'
    })
    expect(launchAndSpawn).toHaveBeenCalledWith(
      expect.objectContaining({ templateId: 'tpl', initialPrompt: 'fix bug' })
    )
  })
})
