// Device pass D1: with no template to launch, the sheet says so, instead of an empty Template row
// and a silently grey Launch (the action-feedback rule).
import { act, create, type ReactTestRenderer } from 'react-test-renderer'
import { describe, expect, it, vi } from 'vitest'
import type { Client } from '../connection/client'
import { ClientProvider } from './ClientContext'
import { LaunchSheet } from './LaunchSheet'
;(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true

const template = {
  id: 't1',
  name: 'Review',
  cwd: '/p',
  model: null,
  permissionMode: null,
  effort: null,
  workspaceId: null,
  initialPrompt: null,
  params: []
}

async function open(templates: unknown[]): Promise<ReactTestRenderer> {
  const request = vi.fn((command: string) =>
    Promise.resolve(command === 'templates.list' ? templates : { folders: [] })
  )
  let tree: ReactTestRenderer | undefined
  await act(async () => {
    tree = create(
      <ClientProvider value={{ request } as unknown as Client}>
        <LaunchSheet visible onClose={vi.fn()} onLaunched={vi.fn()} />
      </ClientProvider>
    )
  })
  return tree as ReactTestRenderer
}

const texts = (tree: ReactTestRenderer): string[] =>
  tree.root.findAll((n) => String(n.type) === 'Text').map((n) => [n.props.children].flat().join(''))

const labels = (tree: ReactTestRenderer): unknown[] =>
  tree.root.findAll((n) => String(n.type) === 'Pressable').map((n) => n.props.accessibilityLabel)

describe('LaunchSheet with no templates', () => {
  it('says there is none, and offers no Launch', async () => {
    const tree = await open([])
    expect(texts(tree)).toContain('No templates yet. Create one on the desktop.')
    expect(labels(tree)).not.toContain('Launch')
    expect(labels(tree)).toContain('Cancel')
  })

  it('with a template it shows the form and Launch, and no empty state', async () => {
    const tree = await open([template])
    expect(texts(tree)).not.toContain('No templates yet. Create one on the desktop.')
    expect(labels(tree)).toContain('Launch')
    expect(labels(tree)).toContain('Review')
  })
})
