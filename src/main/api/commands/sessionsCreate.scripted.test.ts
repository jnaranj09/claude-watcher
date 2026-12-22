// Scripted sessions (ADR 0005, F18 Task 6): the API door `POST /v1/sessions` copies the
// template's `scripted` / `canSend` onto its launch request, and adds neither for a plain one.
import { describe, expect, it } from 'vitest'
import type { Template } from '../../../shared/schemas/template'
import { makeFakeContext } from '../testSupport'
import { sessionsCreateCommand } from './sessionsCreate'

const BASE: Template = {
  id: 'tpl',
  name: 'orchestrated',
  cwd: '/work/proj',
  model: null,
  permissionMode: null,
  effort: null,
  workspaceId: null,
  initialPrompt: 'Look around',
  params: [],
  promptShortcutId: null,
  favorite: false
}

async function launchOf(template: Template): Promise<unknown> {
  const f = makeFakeContext({ templates: [template] })
  await sessionsCreateCommand.handler?.(f.ctx, {
    params: {},
    query: {},
    body: { templateId: template.id, name: 'n', args: [] }
  })
  expect(f.launcher.launches).toHaveLength(1)
  return f.launcher.launches[0]
}

describe('sessions.create and the scripted flags', () => {
  it('a scripted template launches with both flags', async () => {
    expect(await launchOf({ ...BASE, scripted: true, canSend: true })).toMatchObject({
      scripted: true,
      canSend: true
    })
  })

  it('a plain template launches with neither key', async () => {
    const req = await launchOf(BASE)
    expect(req).not.toHaveProperty('scripted')
    expect(req).not.toHaveProperty('canSend')
  })
})
