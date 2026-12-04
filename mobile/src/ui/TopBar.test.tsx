// A tappable title (`onTitlePress`) is a 48 dp touch target and stays out of TalkBack, which
// reaches the same action through the leading IconButton.
import { act, create, type ReactTestRenderer } from 'react-test-renderer'
import { describe, expect, it } from 'vitest'
import { StyleSheet } from 'react-native'
import { TopBar } from './TopBar'
import { touch } from './tokens'
;(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true

const noop = (): void => {}

async function titleOf(): Promise<ReturnType<ReactTestRenderer['root']['find']>> {
  let tree: ReactTestRenderer | undefined
  await act(async () => {
    tree = create(
      <TopBar
        title="Personal"
        leading={{ glyph: '≡', label: 'Workspaces', onPress: noop }}
        onTitlePress={noop}
      />
    )
  })
  return (tree as ReactTestRenderer).root.find(
    (n) => String(n.type) === 'Pressable' && n.props.testID === 'top-bar-title'
  )
}

describe('TopBar onTitlePress', () => {
  it('makes the title at least a 48 dp touch target', async () => {
    const title = await titleOf()
    const style = StyleSheet.flatten(title.props.style) as {
      minHeight?: number
    }
    expect(style.minHeight).toBeGreaterThanOrEqual(touch.min)
  })

  it('keeps the tappable title out of TalkBack', async () => {
    const title = await titleOf()
    expect(title.props.accessible).toBe(false)
  })
})
