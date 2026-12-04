// With no template to launch, the sheet still launches: `No template` (a plain claude in a folder,
// like the desktop's folder pick) is picked, so the Template row is never empty.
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

const labels = (tree: ReactTestRenderer): unknown[] =>
  tree.root.findAll((n) => String(n.type) === 'Pressable').map((n) => n.props.accessibilityLabel)

const selected = (tree: ReactTestRenderer): unknown[] =>
  tree.root
    .findAll((n) => String(n.type) === 'Pressable' && n.props.accessibilityState?.selected === true)
    .map((n) => n.props.accessibilityLabel)

describe('LaunchSheet with no templates', () => {
  it('picks No template and offers Launch, so a folder launch is still possible', async () => {
    const tree = await open([])
    expect(selected(tree)).toEqual(['No template'])
    expect(labels(tree)).toContain('Launch')
    expect(labels(tree)).toContain('Cancel')
  })

  it('with a template it picks the template and still offers No template', async () => {
    const tree = await open([template])
    expect(selected(tree)).toEqual(['Review'])
    expect(labels(tree)).toContain('No template')
    expect(labels(tree)).toContain('Launch')
  })
})
