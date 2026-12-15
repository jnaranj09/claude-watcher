import { describe, expect, it } from 'vitest'
import type { ApiTemplate } from '@shared/schemas/api'
import {
  canLaunch,
  canRun,
  defaultFolder,
  keptArgs,
  launchProblem,
  NO_TEMPLATE,
  toRequest
} from './launchForm'

const template: ApiTemplate = {
  id: 't1',
  name: 'Review',
  cwd: '/home/me/app',
  model: null,
  permissionMode: null,
  effort: null,
  workspaceId: null,
  initialPrompt: null,
  params: [],
  promptBroken: false,
  promptVersion: '0123456789abcdef'
}
const withParam: ApiTemplate = {
  ...template,
  initialPrompt: 'Review $1',
  params: [{ label: 'Branch', pattern: '[a-z]+', maxLength: 20 }]
}
const broken: ApiTemplate = { ...template, promptBroken: true }
const V = '0123456789abcdef'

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
    expect(toRequest(ready, 'skip')).toEqual({
      templateId: 't1',
      name: 'fix tests',
      folder: { recent: '/a' },
      prompt: { kind: 'skip', promptVersion: V }
    })
  })

  it('makes a typed folder body, trimmed', () => {
    expect(
      toRequest({ ...ready, folder: { kind: 'typed', path: ' /tmp/x ' } }, 'skip')?.folder
    ).toEqual({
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
    expect(toRequest(form, 'skip')).toBeNull()
  })

  it('needs every template argument filled', () => {
    const form = { ...ready, template: withParam }
    expect(launchProblem({ ...form, args: [] })).not.toBeNull()
    expect(canLaunch({ ...form, args: [] })).toBe(false)
    expect(canLaunch({ ...form, args: [' '] })).toBe(false)
    expect(canLaunch({ ...form, args: ['Main'] })).toBe(false)
    expect(launchProblem({ ...form, args: ['main'] })).toBeNull()
    expect(canLaunch({ ...form, args: ['main'] })).toBe(true)
  })

  it('keeps a blank Any text value from launching', () => {
    const anyText: ApiTemplate = {
      ...withParam,
      params: [{ label: 'Note', pattern: null, maxLength: 20 }]
    }
    const form = { ...ready, template: anyText, args: [' '] }
    expect(canLaunch(form)).toBe(false)
    expect(toRequest(form, 'run')).toBeNull()
  })
})

describe('the request for each prompt state', () => {
  const base = {
    name: 'fix',
    folder: { kind: 'recent' as const, path: '/a' },
    args: [] as string[]
  }
  const where = { name: 'fix', folder: { recent: '/a' } }

  it('ready, run: the values and the version', () => {
    expect(toRequest({ ...base, template: withParam, args: ['main'] }, 'run')).toEqual({
      templateId: 't1',
      ...where,
      prompt: { kind: 'run', args: ['main'], promptVersion: V }
    })
  })

  it('ready, skip: the version and no values', () => {
    expect(toRequest({ ...base, template: withParam, args: ['main'] }, 'skip')?.prompt).toEqual({
      kind: 'skip',
      promptVersion: V
    })
  })

  it('broken, skip: the version; run is refused and Launch is off', () => {
    const form = { ...base, template: broken }
    expect(toRequest(form, 'skip')?.prompt).toEqual({ kind: 'skip', promptVersion: V })
    expect(toRequest(form, 'run')).toBeNull()
    expect(canLaunch(form)).toBe(false)
  })

  it('no prompt, skip: the version', () => {
    expect(toRequest({ ...base, template }, 'skip')?.prompt).toEqual({
      kind: 'skip',
      promptVersion: V
    })
  })

  it('plain launch, skip: no version', () => {
    expect(toRequest({ ...base, template: NO_TEMPLATE }, 'skip')?.prompt).toEqual({ kind: 'skip' })
  })
})

describe('keptArgs', () => {
  const p = (label: string): ApiTemplate['params'][number] => ({
    label,
    pattern: null,
    maxLength: 20
  })

  it('keeps a value whose label is unchanged and clears a changed one', () => {
    expect(
      keptArgs([p('Ticket'), p('Language')], ['HD-1', 'fr'], [p('Ticket'), p('Tongue')])
    ).toEqual(['HD-1', ''])
  })

  it('gives a new row an empty value', () => {
    expect(keptArgs([p('Ticket')], ['HD-1'], [p('Ticket'), p('Extra')])).toEqual(['HD-1', ''])
  })
})

describe('canRun', () => {
  const form = { name: 'fix', folder: { kind: 'recent' as const, path: '/a' } }

  it('refuses more values than the prompt has params, where the problem line says nothing', () => {
    const args = ['x', 'y']
    expect(launchProblem({ ...form, template: withParam, args })).toBeNull()
    expect(canRun({ ...form, template: withParam, args })).toBe(false)
  })
})
