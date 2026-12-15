// The launch form in the shown workspace: which templates it offers, `No template` (a plain claude
// in a folder, like the desktop's folder pick), and the workspace the body names.
import { describe, expect, it } from 'vitest'
import type { ApiTemplate } from '@shared/schemas/api'
import { SESSION_NAME_MAX_LENGTH } from '@shared/schemas/launch'
import { canLaunch, folderName, NO_TEMPLATE, toRequest, visibleTemplates } from './launchForm'

const template: ApiTemplate = {
  id: 'g',
  name: 'Global',
  cwd: '/p',
  model: null,
  permissionMode: null,
  effort: null,
  workspaceId: null,
  initialPrompt: null,
  params: [],
  promptBroken: false,
  promptVersion: '0123456789abcdef'
}
const inA: ApiTemplate = { ...template, id: 'a', workspaceId: 'ws-a' }
const inB: ApiTemplate = { ...template, id: 'b', workspaceId: 'ws-b' }

describe('visibleTemplates', () => {
  it("offers global templates and the shown workspace's own, never another workspace's", () => {
    expect(visibleTemplates([template, inA, inB], 'ws-b').map((t) => t.id)).toEqual(['g', 'b'])
  })
})

describe('No template', () => {
  const form = {
    template: NO_TEMPLATE,
    name: ' api ',
    folder: { kind: 'recent' as const, path: '/work/api' },
    args: [],
    workspaceId: 'ws-b'
  }

  it('sends no template id and a plain skip, in the shown workspace', () => {
    expect(toRequest(form, 'skip')).toEqual({
      name: 'api',
      folder: { recent: '/work/api' },
      prompt: { kind: 'skip' },
      workspaceId: 'ws-b'
    })
  })

  it('still needs a folder and a name', () => {
    expect(canLaunch({ ...form, folder: null })).toBe(false)
    expect(canLaunch({ ...form, name: ' ' })).toBe(false)
  })

  it('a template launch names the shown workspace too', () => {
    expect(toRequest({ ...form, template }, 'skip')?.workspaceId).toBe('ws-b')
  })
})

describe('folderName', () => {
  it("is the folder's last part, like the desktop's prefill", () => {
    expect(folderName('/home/me/work/api/')).toBe('api')
  })

  it('is cut to the session name limit', () => {
    expect(folderName(`/${'x'.repeat(500)}`)).toHaveLength(SESSION_NAME_MAX_LENGTH)
  })
})
