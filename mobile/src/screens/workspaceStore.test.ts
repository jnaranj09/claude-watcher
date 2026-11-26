import { describe, expect, it } from 'vitest'
import type { ApiWorkspace } from '@shared/schemas/api'
import { shownWorkspace } from './workspaceStore'

const ws = (id: string, active = false): ApiWorkspace => ({ id, name: id, color: 'indigo', active })

describe('shownWorkspace', () => {
  const list = [ws('a'), ws('b', true), ws('c')]

  it("shows the operator's pick", () => {
    expect(shownWorkspace(list, 'c')?.id).toBe('c')
  })

  it("falls back to the desktop's active workspace, then the first", () => {
    expect(shownWorkspace(list, null)?.id).toBe('b')
    expect(shownWorkspace([ws('a'), ws('c')], null)?.id).toBe('a')
  })

  it('ignores a pick that no longer exists', () => {
    expect(shownWorkspace(list, 'gone')?.id).toBe('b')
  })

  it('is null for no workspaces', () => {
    expect(shownWorkspace([], null)).toBeNull()
  })
})
