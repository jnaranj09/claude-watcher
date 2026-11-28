// The compose box's Send when the connection drops at that moment (maintainability: no silent
// failure): a send the client refuses keeps the box and its items, so the message is not lost.
// The connection notice already says why; the box adds no word of its own.
import { act, create, type ReactTestRenderer } from 'react-test-renderer'
import { beforeEach, describe, expect, it } from 'vitest'
import { ComposeBox } from './ComposeBox'
import { composeFor, useComposeStore } from './composeModel'
;(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true

const T = 't1'

function pendingDone(): void {
  const box = composeFor(T)
  box.add({ id: 'a', name: 'x.png', size: 1 })
  box.done('a', '/up/x.png')
  box.setText('look')
}

async function pressSend(answers: boolean[]): Promise<{ tree: ReactTestRenderer; sent: string[] }> {
  const sent: string[] = []
  const onSend = (data: string): boolean => {
    sent.push(data)
    return answers[sent.length - 1] ?? true
  }
  let tree: ReactTestRenderer | undefined
  await act(async () => {
    tree = create(<ComposeBox terminalId={T} blocked={false} disabled={false} onSend={onSend} />)
  })
  const t = tree as ReactTestRenderer
  const button = t.root.find(
    (n) => String(n.type) === 'Pressable' && n.props.accessibilityLabel === 'Send'
  )
  await act(async () => button.props.onPress())
  return { tree: t, sent }
}

beforeEach(() => useComposeStore.setState({ boxes: {} }))

describe('ComposeBox Send', () => {
  it('both sends accepted: the box empties', async () => {
    pendingDone()
    const { sent } = await pressSend([true, true])
    expect(sent).toEqual(['/up/x.png look', '\r'])
    expect(composeFor(T).items).toEqual([])
  })

  it('a refused message keeps the box, its text and its items', async () => {
    pendingDone()
    const { tree } = await pressSend([false])
    expect(composeFor(T).items.map((i) => i.name)).toEqual(['x.png'])
    expect(composeFor(T).text).toBe('look')
    expect(tree.root.findAll((n) => n.props.testID === 'compose-box').length).toBeGreaterThan(0)
  })

  it('an accepted message empties the box even when its Enter is refused', async () => {
    // The text already sits in claude's prompt: keeping the box would type it twice on the
    // next Send. Enter from the extra keys submits it.
    pendingDone()
    const { sent } = await pressSend([true, false])
    expect(sent).toEqual(['/up/x.png look', '\r'])
    expect(composeFor(T).items).toEqual([])
  })

  it('a refused message is not followed by an Enter', async () => {
    pendingDone()
    const { sent } = await pressSend([false])
    expect(sent).toEqual(['/up/x.png look'])
  })
})
