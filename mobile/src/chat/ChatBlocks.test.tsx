// Invariants I13, I16 (phone half) and I26 (phone half) of the phone Chat view (spec 2026-12-16
// "Invariants", "Phone" Rendering and Links; ADR 0004, D17, D29, E4, E18, E19). I13: every
// `ChatBlock` renders as native views (no WebView, no HTML); a link opens only from the sheet's
// `Open link` and only for `http:`/`https:`, with the parsed href, never on render or on the first
// tap. I16: the deepest valid tree renders without a `RangeError`. I26: the long-message note shows
// for `cut` or `blocksCut`, and a fold with `more` ends its names with `, …`.
// LOCKED (`docs/agent/invariants.lock`): a builder never edits this file; changing an invariant is
// the owner's act.
import { act, create, type ReactTestInstance, type ReactTestRenderer } from 'react-test-renderer'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import type { ChatBlock, ChatItem, ChatTarget, Span } from '@shared/remote/chat'
import type { Client } from '../connection/client'
import { ClientProvider } from '../screens/ClientContext'
import { ChatItemView } from './ChatItemView'
;(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true

const openURL = vi.hoisted(() => vi.fn((url: string) => Promise.resolve(url.length > 0)))
vi.mock('react-native', async (importOriginal) => ({
  ...(await importOriginal<Record<string, unknown>>()),
  Linking: { openURL, canOpenURL: () => Promise.resolve(true) }
}))
vi.mock('expo-clipboard', () => ({ setStringAsync: () => Promise.resolve(true) }))

const ID = '300:0f170000-0000-4000-8000-0000000000c1'
const TARGET: ChatTarget = { kind: 'live', terminalId: 't1' }
const LONG_NOTE = 'Long message: showing the first part. Copy gets all of it.'

const t = (text: string): Span => ({ kind: 'text', text })
const para = (...spans: Span[]): ChatBlock => ({ kind: 'paragraph', spans })
const answerOf = (
  blocks: ChatBlock[],
  over: Partial<Extract<ChatItem, { kind: 'answer' }>> = {}
): ChatItem => ({
  kind: 'answer',
  id: ID,
  blocks,
  blocksCut: false,
  raw: 'raw text',
  cut: false,
  ...over
})

const mounted: ReactTestRenderer[] = []
function render(item: ChatItem): ReactTestRenderer {
  const client = { request: vi.fn(), send: vi.fn(), onFrame: () => () => undefined }
  let tree: ReactTestRenderer | undefined
  act(() => {
    tree = create(
      <ClientProvider value={client as unknown as Client}>
        <ChatItemView item={item} target={TARGET} onCopyFailed={() => undefined} />
      </ClientProvider>
    )
  })
  mounted.push(tree as ReactTestRenderer)
  return tree as ReactTestRenderer
}

/** Every string drawn, in order. */
function strings(tree: ReactTestRenderer): string[] {
  const out: string[] = []
  const walk = (node: unknown): void => {
    if (typeof node === 'string') out.push(node)
    else if (Array.isArray(node)) node.forEach(walk)
    else if (node !== null && typeof node === 'object' && 'children' in node) {
      walk((node as { children: unknown }).children)
    }
  }
  walk(tree.toJSON())
  return out
}
const shown = (tree: ReactTestRenderer): string => strings(tree).join('')
const hostTypes = (tree: ReactTestRenderer): Set<string> =>
  new Set(tree.root.findAll((n) => typeof n.type === 'string').map((n) => String(n.type)))
const links = (tree: ReactTestRenderer): ReactTestInstance[] =>
  tree.root.findAll(
    (n) => typeof n.type === 'string' && String(n.props.testID ?? '').startsWith('chat-link-')
  )
const pressLabel = (tree: ReactTestRenderer, label: string): void => {
  const node = tree.root.find(
    (n) => String(n.type) === 'Pressable' && n.props.accessibilityLabel === label
  )
  act(() => (node.props.onPress as () => void)())
}

beforeEach(() => {
  openURL.mockClear()
})
afterEach(() => {
  for (const tree of mounted.splice(0)) act(() => tree.unmount())
})

const EVERY_BLOCK: ChatBlock[] = [
  { kind: 'heading', level: 1, spans: [t('Title')] },
  para(
    t('plain '),
    { kind: 'strong', spans: [t('bold')] },
    { kind: 'emphasis', spans: [t('em')] },
    { kind: 'strike', spans: [t('gone')] },
    { kind: 'code', text: 'inline' },
    { kind: 'break' },
    { kind: 'link', href: 'https://x.example/', spans: [t('a link')] }
  ),
  { kind: 'rule' },
  { kind: 'list', ordered: true, start: 3, items: [[para(t('three'))], [para(t('four'))]] },
  { kind: 'code', lang: 'ts', text: 'const a = 1', cut: false },
  { kind: 'quote', blocks: [para(t('quoted'))] },
  {
    kind: 'table',
    align: ['left', null],
    header: [[t('h1')], [t('h2')]],
    rows: [[[t('c1')], [t('c2')]]]
  }
]

describe('I13: every ChatBlock renders as native views', () => {
  it('every block and span kind draws its text with View, Text, ScrollView and Pressable only', () => {
    const tree = render(answerOf(EVERY_BLOCK))
    const text = shown(tree)
    for (const word of ['Title', 'bold', 'em', 'gone', 'inline', 'a link', 'three', 'four']) {
      expect(text).toContain(word)
    }
    for (const word of ['const a = 1', 'quoted', 'h1', 'h2', 'c1', 'c2']) {
      expect(text).toContain(word)
    }
    const allowed = new Set(['View', 'Text', 'ScrollView', 'Pressable', 'Image', 'Modal'])
    for (const type of hostTypes(tree)) expect(allowed.has(type)).toBe(true)
  })

  it('HTML-looking text is drawn as text, never as markup', () => {
    const tree = render(answerOf([para(t('<b>x</b><script>alert(1)</script>'))]))
    expect(shown(tree)).toContain('<b>x</b><script>alert(1)</script>')
    expect(hostTypes(tree).has('WebView')).toBe(false)
  })
})

describe('I13: links open only from the sheet, only http and https, with the parsed href', () => {
  it.each([
    'javascript:alert(1)',
    'JAVASCRIPT:alert(1)',
    ' javascript:alert(1)',
    'intent://x',
    'file:///etc/passwd',
    'content://x',
    'httpx://x',
    'mailto:a@b'
  ])('%s: drawn as text, nothing opens', (href) => {
    const tree = render(answerOf([para({ kind: 'link', href, spans: [t('label')] })]))
    expect(shown(tree)).toContain('label')
    expect(links(tree)).toEqual([])
    for (const node of tree.root.findAll((n) => typeof n.props.onPress === 'function')) {
      act(() => (node.props.onPress as () => void)())
    }
    expect(openURL).not.toHaveBeenCalled()
  })

  it.each([
    ['http://x', 'x', 'http://x/'],
    ['HTTPS://x', 'x', 'https://x/'],
    ['https://good.example\\@evil.example', 'good.example', 'https://good.example/@evil.example']
  ])(
    '%s: never on render or the first tap; the sheet shows %s and Open link opens %s once',
    (href, host, parsed) => {
      const tree = render(answerOf([para({ kind: 'link', href, spans: [t('label')] })]))
      expect(openURL).not.toHaveBeenCalled()
      const link = links(tree)[0] as ReactTestInstance
      expect(link.props.testID).toBe(`chat-link-${ID}-0`)
      act(() => (link.props.onPress as () => void)())
      expect(openURL).not.toHaveBeenCalled()
      const text = strings(tree)
      expect(text).toContain(host)
      expect(text).toContain(parsed)
      expect(text).toContain('Open link')
      expect(text).toContain('Cancel')
      pressLabel(tree, 'Open link')
      expect(openURL).toHaveBeenCalledTimes(1)
      expect(openURL).toHaveBeenCalledWith(parsed)
    }
  )

  it('Cancel closes the sheet and opens nothing', () => {
    const tree = render(
      answerOf([para({ kind: 'link', href: 'https://x.example/', spans: [t('l')] })])
    )
    act(() => ((links(tree)[0] as ReactTestInstance).props.onPress as () => void)())
    pressLabel(tree, 'Cancel')
    expect(strings(tree)).not.toContain('Open link')
    expect(openURL).not.toHaveBeenCalled()
  })
})

/** `depth` levels of quotes, the innermost a paragraph saying `deep`. */
const quoteTree = (depth: number): ChatBlock =>
  depth <= 1 ? para(t('deep')) : { kind: 'quote', blocks: [quoteTree(depth - 1)] }
const listTree = (depth: number): ChatBlock =>
  depth <= 1
    ? para(t('deep'))
    : { kind: 'list', ordered: false, start: null, items: [[listTree(depth - 1)]] }
const spanTree = (depth: number): Span =>
  depth <= 1 ? t('deep') : { kind: 'strong', spans: [spanTree(depth - 1)] }

describe('I16 (phone half): the deepest valid tree renders', () => {
  it.each([
    ['8 nested quotes', [quoteTree(8)]],
    ['8 nested lists', [listTree(8)]],
    ['8 nested spans', [para(spanTree(8))]],
    ['400 blocks', Array.from({ length: 400 }, () => para(t('deep')))]
  ])('%s renders without a RangeError', (_n, blocks) => {
    const tree = render(answerOf(blocks))
    expect(shown(tree)).toContain('deep')
  })
})

describe('I26 (phone half): notes and folds', () => {
  it.each([
    ['blocksCut', { blocksCut: true }, true],
    ['cut', { cut: true }, true],
    ['neither', {}, false]
  ])('an answer with %s shows the long-message note: %s', (_n, over, note) => {
    const tree = render(answerOf([para(t('body'))], over))
    expect(strings(tree).includes(LONG_NOTE)).toBe(note)
  })

  it.each<[Extract<ChatItem, { kind: 'tools' }>, string]>([
    [{ kind: 'tools', id: ID, names: ['Bash'], more: false, count: 1 }, 'Ran 1 tool: Bash'],
    [
      { kind: 'tools', id: ID, names: ['Bash', 'Read', 'Grep'], more: false, count: 4 },
      'Ran 4 tools: Bash, Read, Grep'
    ],
    [
      {
        kind: 'tools',
        id: ID,
        names: ['A1', 'A2', 'A3', 'A4', 'A5', 'A6', 'A7', 'A8'],
        more: true,
        count: 9
      },
      'Ran 9 tools: A1, A2, A3, A4, A5, A6, A7, A8, …'
    ]
  ])('a fold reads %s', (item, line) => {
    expect(shown(render(item))).toContain(line)
  })

  it.each<[ChatItem, string]>([
    [{ kind: 'interrupted', id: ID }, 'Interrupted.'],
    [{ kind: 'apiError', id: ID }, 'Claude got an error from the API.'],
    [{ kind: 'compacted', id: ID }, 'Conversation compacted.']
  ])('the %s marker reads its line', (item, line) => {
    expect(shown(render(item))).toContain(line)
  })
})
