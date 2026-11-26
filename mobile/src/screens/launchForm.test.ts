import { describe, expect, it } from 'vitest'
import type { ApiTemplate } from '@shared/schemas/api'
import { canLaunch, defaultFolder, toRequest } from './launchForm'

const template: ApiTemplate = {
  id: 't1',
  name: 'Review',
  cwd: '/home/me/app',
  model: null,
  permissionMode: null,
  effort: null,
  workspaceId: null,
  initialPrompt: null,
  params: []
}
const withParam: ApiTemplate = {
  ...template,
  initialPrompt: 'Review $1',
  params: [{ label: 'Branch', pattern: '[a-z]+', maxLength: 20 }]
}

describe('defaultFolder', () => {
  it("starts in the template's own folder, as a recent one when main listed it", () => {
    expect(defaultFolder(template, ['/home/me/app'])).toEqual({
      kind: 'recent',
      path: '/home/me/app'
    })
    expect(defaultFolder(template, ['/other'])).toEqual({ kind: 'typed', path: '/home/me/app' })
  })
})

describe('canLaunch and toRequest', () => {
  const ready = {
    template,
    name: ' fix tests ',
    folder: { kind: 'recent' as const, path: '/a' },
    args: []
  }

  it('makes a trimmed body for a recent folder', () => {
    expect(toRequest(ready)).toEqual({
      templateId: 't1',
      name: 'fix tests',
      folder: { recent: '/a' },
      args: []
    })
  })

  it('makes a typed folder body, trimmed', () => {
    expect(toRequest({ ...ready, folder: { kind: 'typed', path: ' /tmp/x ' } })?.folder).toEqual({
      typed: '/tmp/x'
    })
  })

  it.each([
    ['no template', { ...ready, template: null }],
    ['no folder', { ...ready, folder: null }],
    ['a blank name', { ...ready, name: '  ' }],
    ['a blank typed path', { ...ready, folder: { kind: 'typed' as const, path: ' ' } }]
  ])('cannot launch with %s', (_name, form) => {
    expect(canLaunch(form)).toBe(false)
    expect(toRequest(form)).toBeNull()
  })

  it('needs every template argument filled, and sends none for a template without params', () => {
    const form = { ...ready, template: withParam }
    expect(canLaunch({ ...form, args: [] })).toBe(false)
    expect(canLaunch({ ...form, args: [' '] })).toBe(false)
    expect(toRequest({ ...form, args: ['main'] })?.args).toEqual(['main'])
    expect(toRequest({ ...ready, args: ['stale'] })?.args).toEqual([])
  })
})
