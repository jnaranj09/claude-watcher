// Invariants I1 (phone half) and I14 of the phone Chat view (spec 2026-12-16 "Invariants", machine
// M3, "Phone" Copy; D43, D46, E15). I1: the clipboard gets the answer's `raw`, or, when `cut`, the
// text `chat.item` fetched; a code block's Copy gets its `text`. I14: `✓ Copied`, then back to
// `Copy` after 2 s; a cut message fetches first and its button is busy meanwhile; each refusal shows
// its line (`too_large` → `Too long to copy from the phone.`, any other refusal, a timeout or a
// clipboard failure → `Could not copy.`); a late answer after the item left the list is dropped; no
// haptic; a `cut` code block in an uncut message shows `Long code: Copy gets the whole message.`,
// and its Copy puts `raw` on the clipboard and sends no `chat.item`.
// Reading of the seam: the refusal line is shown by the item itself or handed, as that exact text,
// to `onCopyFailed` (the view's Banner shows it); the test accepts either.
// LOCKED (`docs/agent/invariants.lock`): a builder never edits this file; changing an invariant is
// the owner's act.
import { act, create, type ReactTestInstance, type ReactTestRenderer } from 'react-test-renderer'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import type { ChatBlock, ChatItem, ChatTarget } from '@shared/remote/chat'
import type { Client } from '../connection/client'
import { RpcError } from '../connection/rpc'
import { ClientProvider } from '../screens/ClientContext'
import { calls as hapticCalls, reset as resetHaptics } from '../ui/testing/hapticsStub'
import { ChatItemView } from './ChatItemView'
;(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true

const clip = vi.hoisted(() => ({ fail: false, texts: [] as string[] }))
vi.mock('expo-clipboard', () => ({
  setStringAsync: (text: string) => {
    if (clip.fail) return Promise.reject(new Error('clipboard unavailable'))
    clip.texts.push(text)
    return Promise.resolve(true)
  }
}))

const ID = '900:0f170000-0000-4000-8000-0000000000d1'
const TARGET: ChatTarget = { kind: 'live', terminalId: 't1' }
const RAW = 'Here is `x`:\n\n```ts\nconst x = 1\t// tab\n```\n'
const FULL = `${RAW}and the rest of a very long message`
const CODE_TEXT = 'const x = 1\t// tab'
const CODE: ChatBlock = { kind: 'code', lang: 'ts', text: CODE_TEXT, cut: false }

const answerOf = (over: Partial<Extract<ChatItem, { kind: 'answer' }>> = {}): ChatItem => ({
  kind: 'answer',
  id: ID,
  blocks: [{ kind: 'paragraph', spans: [{ kind: 'text', text: 'Here is x:' }] }, CODE],
  blocksCut: false,
  raw: RAW,
  cut: false,
  ...over
})

interface Rig {
  tree: ReactTestRenderer
  request: ReturnType<typeof vi.fn>
  failed: ReturnType<typeof vi.fn>
  answer(value: unknown): Promise<void>
  refuse(error: unknown): Promise<void>
}

function render(item: ChatItem): Rig {
  let settle: { resolve(v: unknown): void; reject(e: unknown): void } | null = null
  const request = vi.fn(
    () =>
      new Promise((resolve, reject) => {
        settle = { resolve, reject }
      })
  )
  const failed = vi.fn()
  const client = { request, send: vi.fn(), onFrame: () => () => undefined }
  let tree: ReactTestRenderer | undefined
  act(() => {
    tree = create(
      <ClientProvider value={client as unknown as Client}>
        <ChatItemView item={item} target={TARGET} onCopyFailed={failed} />
      </ClientProvider>
    )
  })
  return {
    tree: tree as ReactTestRenderer,
    request,
    failed,
    answer: (value) =>
      act(async () => {
        settle?.resolve(value)
        await vi.advanceTimersByTimeAsync(0)
      }),
    refuse: (error) =>
      act(async () => {
        settle?.reject(error)
        await vi.advanceTimersByTimeAsync(0)
      })
  }
}

function textIn(node: ReactTestInstance | string): string {
  if (typeof node === 'string') return node
  return node.children.map(textIn).join('')
}
const byTestId = (tree: ReactTestRenderer, id: string): ReactTestInstance =>
  tree.root.find((n) => String(n.type) === 'Pressable' && n.props.testID === id)
const press = (tree: ReactTestRenderer, id: string): Promise<void> =>
  act(async () => {
    ;(byTestId(tree, id).props.onPress as () => void)()
    await vi.advanceTimersByTimeAsync(0)
  })
const copyId = `chat-copy-${ID}`
const codeCopyId = `chat-code-copy-${ID}-0`

/** The line the operator sees for a failed copy: drawn by the item, or handed to `onCopyFailed`. */
const failureShown = (rig: Rig, line: string): boolean =>
  textIn(rig.tree.root).includes(line) || rig.failed.mock.calls.some((c) => c.includes(line))

const mounted: ReactTestRenderer[] = []
beforeEach(() => {
  vi.useFakeTimers()
  clip.fail = false
  clip.texts.length = 0
  resetHaptics()
})
afterEach(() => {
  for (const tree of mounted.splice(0)) act(() => tree.unmount())
  vi.useRealTimers()
})
const track = (rig: Rig): Rig => {
  mounted.push(rig.tree)
  return rig
}

describe('I1 (phone half): Copy puts exactly the text on the clipboard', () => {
  it("an uncut message's Copy copies raw, with no chat.item", async () => {
    const rig = track(render(answerOf()))
    await press(rig.tree, copyId)
    expect(clip.texts).toEqual([RAW])
    expect(rig.request).not.toHaveBeenCalled()
  })

  it("a cut message's Copy copies the fetched text", async () => {
    const rig = track(render(answerOf({ cut: true })))
    await press(rig.tree, copyId)
    expect(rig.request).toHaveBeenCalledWith('chat.item', { body: { target: TARGET, itemId: ID } })
    await rig.answer({ text: FULL })
    expect(clip.texts).toEqual([FULL])
  })

  it("a code block's Copy copies its text exactly", async () => {
    const rig = track(render(answerOf()))
    await press(rig.tree, codeCopyId)
    expect(clip.texts).toEqual([CODE_TEXT])
    expect(rig.request).not.toHaveBeenCalled()
  })
})

describe('I14: Copy feedback (M3)', () => {
  it('✓ Copied, then Copy again after 2 s; no haptic', async () => {
    const rig = track(render(answerOf()))
    expect(textIn(byTestId(rig.tree, copyId))).toBe('Copy')
    await press(rig.tree, copyId)
    expect(textIn(byTestId(rig.tree, copyId))).toBe('✓ Copied')
    await act(async () => {
      await vi.advanceTimersByTimeAsync(1999)
    })
    expect(textIn(byTestId(rig.tree, copyId))).toBe('✓ Copied')
    await act(async () => {
      await vi.advanceTimersByTimeAsync(1)
    })
    expect(textIn(byTestId(rig.tree, copyId))).toBe('Copy')
    expect(hapticCalls).toEqual([])
  })

  it('a cut message fetches first and its button is busy until the answer', async () => {
    const rig = track(render(answerOf({ cut: true })))
    await press(rig.tree, copyId)
    expect(byTestId(rig.tree, copyId).props.accessibilityState).toMatchObject({ busy: true })
    expect(clip.texts).toEqual([])
    await rig.answer({ text: FULL })
    expect(byTestId(rig.tree, copyId).props.accessibilityState).toMatchObject({ busy: false })
    expect(textIn(byTestId(rig.tree, copyId))).toBe('✓ Copied')
  })

  it.each([
    ['too_large', new RpcError('too_large', 413), 'Too long to copy from the phone.'],
    ['item_stale', new RpcError('item_stale', 409), 'Could not copy.'],
    ['another refusal', new RpcError('session_not_found', 404), 'Could not copy.'],
    ['a timeout', new RpcError('rpc_timeout', null), 'Could not copy.']
  ])('%s shows its line and copies nothing', async (_n, error, line) => {
    const rig = track(render(answerOf({ cut: true })))
    await press(rig.tree, copyId)
    await rig.refuse(error)
    expect(failureShown(rig, line)).toBe(true)
    expect(clip.texts).toEqual([])
    expect(textIn(byTestId(rig.tree, copyId))).toBe('Copy')
  })

  it('a clipboard failure shows Could not copy.', async () => {
    clip.fail = true
    const rig = track(render(answerOf()))
    await press(rig.tree, copyId)
    expect(failureShown(rig, 'Could not copy.')).toBe(true)
    expect(textIn(byTestId(rig.tree, copyId))).toBe('Copy')
  })

  it('a late answer after the item left the list is dropped', async () => {
    const rig = render(answerOf({ cut: true }))
    await press(rig.tree, copyId)
    act(() => rig.tree.unmount())
    await rig.answer({ text: FULL })
    expect(clip.texts).toEqual([])
    expect(rig.failed).not.toHaveBeenCalled()
  })

  it('a cut code block in an uncut message: the note, and Copy puts raw with no chat.item', async () => {
    const cutCode: ChatBlock = { kind: 'code', lang: null, text: 'const x', cut: true }
    const rig = track(render(answerOf({ blocks: [cutCode], blocksCut: true })))
    expect(textIn(rig.tree.root)).toContain('Long code: Copy gets the whole message.')
    await press(rig.tree, codeCopyId)
    expect(clip.texts).toEqual([RAW])
    expect(rig.request).not.toHaveBeenCalled()
  })

  it('a cut code block in a cut message fetches the whole message, as the message Copy does', async () => {
    const cutCode: ChatBlock = { kind: 'code', lang: null, text: 'const x', cut: true }
    const rig = track(render(answerOf({ blocks: [cutCode], blocksCut: true, cut: true })))
    await press(rig.tree, codeCopyId)
    expect(rig.request).toHaveBeenCalledWith('chat.item', { body: { target: TARGET, itemId: ID } })
    await rig.answer({ text: FULL })
    expect(clip.texts).toEqual([FULL])
  })
})
