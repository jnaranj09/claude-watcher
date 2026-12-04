// The pull indicator (phone-motion D2, D9): one line per state, and the arc's spin while
// Refreshing is the only looping animation; under reduced motion it is never built.
import { act, create, type ReactTestRenderer } from 'react-test-renderer'
import { afterEach, describe, expect, it } from 'vitest'
import { animationCalls, reset, setReducedMotion } from './testing/reanimatedStub'
import { StyleSheet } from 'react-native'
import { PullIndicator } from './PullIndicator'
import { darkColors } from './tokens'
;(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true

type Kind = 'pulling' | 'armed' | 'refreshing'

async function render(state: Kind): Promise<ReactTestRenderer> {
  let tree: ReactTestRenderer | undefined
  await act(async () => {
    tree = create(<PullIndicator state={state} progress={{ value: 0.5 } as never} />)
  })
  return tree as ReactTestRenderer
}

function lines(tree: ReactTestRenderer): string[] {
  return tree.root
    .findAll((n) => String(n.type) === 'Text')
    .map((n) => [n.props.children].flat().join(''))
}

const repeats = (): number => animationCalls.filter((c) => c.fn === 'withRepeat').length

afterEach(() => reset())

describe('PullIndicator', () => {
  it.each([
    ['pulling', 'Pull to refresh'],
    ['armed', 'Release to refresh'],
    ['refreshing', 'Refreshing']
  ] as const)('says one line while %s', async (state, line) => {
    expect(lines(await render(state))).toEqual([line])
  })

  it('spins while refreshing', async () => {
    await render('refreshing')
    expect(repeats()).toBe(1)
  })

  it('draws a part ring while refreshing, even at full progress, so the spin shows', async () => {
    let tree: ReactTestRenderer | undefined
    await act(async () => {
      tree = create(<PullIndicator state="refreshing" progress={{ value: 1 } as never} />)
    })
    const arc = (tree as ReactTestRenderer).root.find((n) => String(n.type) === 'Animated.View')
    const style = StyleSheet.flatten(arc.props.style)
    const borders = [
      style.borderTopColor,
      style.borderRightColor,
      style.borderBottomColor,
      style.borderLeftColor
    ]
    expect(borders.filter((b) => b === darkColors.on)).toHaveLength(3)
    expect(borders.filter((b) => b === 'transparent')).toHaveLength(1)
  })

  it('builds no spin under reduced motion', async () => {
    setReducedMotion(true)
    await render('refreshing')
    expect(repeats()).toBe(0)
  })

  it('does not spin while pulling or armed', async () => {
    await render('pulling')
    await render('armed')
    expect(repeats()).toBe(0)
  })
})
