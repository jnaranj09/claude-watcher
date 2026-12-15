// With no template to launch, the sheet still launches: `No template` (a plain claude in a folder,
// like the desktop's folder pick) is picked, so the Template row is never empty.
import { act, create, type ReactTestRenderer } from 'react-test-renderer'
import { describe, expect, it, vi } from 'vitest'
import type { Client } from '../connection/client'
import { ClientProvider } from './ClientContext'
import { RpcError } from '../connection/rpc'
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
  params: [],
  promptBroken: false,
  promptVersion: '0123456789abcdef'
}

async function open(
  templates: unknown[],
  request = vi.fn((command: string) =>
    Promise.resolve(command === 'templates.list' ? templates : { folders: [] })
  )
): Promise<ReactTestRenderer> {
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

const prompted = {
  ...template,
  initialPrompt: 'Work on $1 in $2.',
  params: [
    { label: 'Ticket', pattern: '[A-Z]+-[0-9]+', maxLength: 20 },
    { label: 'Language', pattern: null, maxLength: 20 }
  ],
  promptVersion: 'aaaaaaaaaaaaaaaa'
}

const texts = (tree: ReactTestRenderer): string[] =>
  tree.root.findAll((n) => String(n.type) === 'Text').map((n) => [n.props.children].flat().join(''))

const press = async (tree: ReactTestRenderer, label: string): Promise<void> => {
  const node = tree.root.findAll(
    (n) => String(n.type) === 'Pressable' && n.props.accessibilityLabel === label
  )[0]
  await act(async () => {
    ;(node?.props.onPress as () => void)()
  })
}

const type = async (tree: ReactTestRenderer, label: string, text: string): Promise<void> => {
  const field = tree.root.findAll(
    (n) => n.props.onChangeText !== undefined && n.props.accessibilityLabel === label
  )[0]
  await act(async () => {
    ;(field?.props.onChangeText as (t: string) => void)(text)
  })
}

const disabled = (tree: ReactTestRenderer, label: string): unknown =>
  tree.root.findAll(
    (n) => String(n.type) === 'Pressable' && n.props.accessibilityLabel === label
  )[0]?.props.accessibilityState?.disabled

describe('LaunchSheet prompt values', () => {
  it('asks one field per parameter, and greys Launch until the values fit', async () => {
    const tree = await open([prompted])
    expect(texts(tree)).toContain('Initial prompt')
    expect(labels(tree)).toContain('Skip prompt')
    await type(tree, 'Session name', 'x')
    expect(disabled(tree, 'Launch')).toBe(true)
    await type(tree, '$1 Ticket', 'HD-42')
    await type(tree, '$2 Language', ' ')
    expect(disabled(tree, 'Launch')).toBe(true)
    await type(tree, '$2 Language', 'fr')
    expect(disabled(tree, 'Launch')).toBe(false)
  })

  it('shows the reason line only once a value was edited', async () => {
    const tree = await open([prompted])
    expect(texts(tree).some((t) => t.includes('is empty'))).toBe(false)
    await type(tree, '$1 Ticket', 'HD-42')
    expect(texts(tree)).toContain('$2 Language is empty. Fill every value, or press Skip prompt.')
  })

  it('has no fields for a prompt without parameters', async () => {
    const tree = await open([{ ...prompted, initialPrompt: 'Just go.', params: [] }])
    const fields = tree.root.findAll((n) => String(n.type) === 'TextInput')
    expect(fields.map((f) => f.props.accessibilityLabel)).toEqual(['Session name'])
    expect(labels(tree)).toContain('Launch')
  })

  it('hides Launch on a broken prompt and says why', async () => {
    const tree = await open([{ ...prompted, initialPrompt: null, params: [], promptBroken: true }])
    expect(labels(tree)).not.toContain('Launch')
    expect(labels(tree)).toContain('Skip prompt')
    expect(texts(tree)).toContain("This template's prompt is missing. Fix it on the desktop.")
  })

  it('on prompt_changed shows the banner, lists again and keeps the matching value', async () => {
    let lists = 0
    const request = vi.fn((command: string) => {
      if (command === 'templates.list') {
        lists += 1
        return Promise.resolve([
          lists === 1
            ? prompted
            : {
                ...prompted,
                promptVersion: 'bbbbbbbbbbbbbbbb',
                params: [prompted.params[0], { ...prompted.params[1], label: 'Tongue' }]
              }
        ])
      }
      if (command === 'sessions.launch') return Promise.reject(new RpcError('prompt_changed', 409))
      return Promise.resolve({ folders: [] })
    })
    const tree = await open([], request)
    await type(tree, 'Session name', 'x')
    await type(tree, '$1 Ticket', 'HD-42')
    await type(tree, '$2 Language', 'fr')
    await press(tree, 'Launch')
    expect(lists).toBe(2)
    expect(texts(tree).join('\n')).toContain('The prompt changed on the desktop.')
    const values = tree.root
      .findAll((n) => String(n.type) === 'TextInput')
      .map((f) => [f.props.accessibilityLabel, f.props.value])
    expect(values).toEqual([
      ['Session name', 'x'],
      ['$1 Ticket', 'HD-42'],
      ['$2 Tongue', '']
    ])
  })

  it('a template that vanished on reload leaves no choice: Launch is off and no plain launch goes', async () => {
    let lists = 0
    const request = vi.fn((command: string) => {
      if (command === 'templates.list') {
        lists += 1
        return Promise.resolve(lists === 1 ? [prompted] : [])
      }
      if (command === 'sessions.launch') return Promise.reject(new RpcError('prompt_changed', 409))
      return Promise.resolve({ folders: [] })
    })
    const tree = await open([], request)
    await type(tree, 'Session name', 'x')
    await type(tree, '$1 Ticket', 'HD-42')
    await type(tree, '$2 Language', 'fr')
    await press(tree, 'Launch')
    expect(selected(tree)).toEqual([])
    expect(disabled(tree, 'Launch')).toBe(true)
    await press(tree, 'Launch')
    expect(request.mock.calls.filter(([c]) => c === 'sessions.launch')).toHaveLength(1)
  })
})

// Which choice each button sends (final review qa#1): Launch on a ready prompt runs it with the
// values and the version the list showed; Skip prompt skips it with that version.
describe('LaunchSheet launch body', () => {
  const launchBodies = (request: ReturnType<typeof vi.fn>): unknown[] =>
    request.mock.calls.filter(([c]) => c === 'sessions.launch').map(([, opts]) => opts)

  const openLaunching = async (): Promise<{
    tree: ReactTestRenderer
    request: ReturnType<typeof vi.fn>
  }> => {
    const request = vi.fn((command: string) => {
      if (command === 'templates.list') return Promise.resolve([prompted])
      if (command === 'sessions.launch') return Promise.resolve({ terminalId: 'term-1' })
      return Promise.resolve({ folders: [] })
    })
    // Not `open`: its request type has no room for the launch's `{ terminalId }` answer.
    let tree: ReactTestRenderer | undefined
    await act(async () => {
      tree = create(
        <ClientProvider value={{ request } as unknown as Client}>
          <LaunchSheet visible onClose={vi.fn()} onLaunched={vi.fn()} />
        </ClientProvider>
      )
    })
    await type(tree as ReactTestRenderer, 'Session name', 'x')
    return { tree: tree as ReactTestRenderer, request }
  }

  it('Launch on a ready prompt sends run with the values and the listed version', async () => {
    const { tree, request } = await openLaunching()
    await type(tree, '$1 Ticket', 'HD-42')
    await type(tree, '$2 Language', 'fr')
    await press(tree, 'Launch')
    const bodies = launchBodies(request)
    expect(bodies).toHaveLength(1)
    expect(bodies[0]).toMatchObject({
      body: {
        templateId: 't1',
        prompt: { kind: 'run', args: ['HD-42', 'fr'], promptVersion: 'aaaaaaaaaaaaaaaa' }
      }
    })
  })

  it('Skip prompt sends skip with the listed version', async () => {
    const { tree, request } = await openLaunching()
    await press(tree, 'Skip prompt')
    const bodies = launchBodies(request)
    expect(bodies).toHaveLength(1)
    expect(bodies[0]).toMatchObject({
      body: { templateId: 't1', prompt: { kind: 'skip', promptVersion: 'aaaaaaaaaaaaaaaa' } }
    })
    expect((bodies[0] as { body: { prompt: object } }).body.prompt).not.toHaveProperty('args')
  })
})
