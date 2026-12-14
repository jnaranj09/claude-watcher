import { beforeEach, describe, expect, it } from 'vitest'
import type { MainFrame } from '@shared/remote/protocol'
import { INITIAL_CONNECTION, useConnectionStore } from '../connection/state'
import { bindBoard } from './boardBinding'
import { usePastStore } from './pastStore'
import { useTagsStore } from './tagsStore'

function fakeClient(): { client: Parameters<typeof bindBoard>[0]; emit: (f: MainFrame) => void } {
  const listeners = new Set<(f: MainFrame) => void>()
  return {
    client: {
      onFrame: (l) => {
        listeners.add(l)
        return () => listeners.delete(l)
      }
    },
    emit: (f) => listeners.forEach((l) => l(f))
  }
}

const tags = [{ id: 'a', name: 'one', color: 'blue' as const, workspaceId: null }]

describe('bindBoard: tags and past.changed', () => {
  beforeEach(() => {
    useTagsStore.getState().clear()
    usePastStore.setState({ changed: 0 })
    useConnectionStore.setState({ ...INITIAL_CONNECTION, state: 'connected' })
  })

  it('a tags frame feeds the tags store', () => {
    const { client, emit } = fakeClient()
    bindBoard(client)
    emit({ type: 'tags', tags })
    expect(useTagsStore.getState().tags).toEqual(tags)
  })

  it('past.changed bumps the past store', () => {
    const { client, emit } = fakeClient()
    bindBoard(client)
    emit({ type: 'past.changed' })
    expect(usePastStore.getState().changed).toBe(1)
  })

  it('connecting clears the tag list to null', () => {
    const { client, emit } = fakeClient()
    bindBoard(client)
    emit({ type: 'tags', tags })
    useConnectionStore.setState({ state: 'connecting' })
    expect(useTagsStore.getState().tags).toBeNull()
  })
})
