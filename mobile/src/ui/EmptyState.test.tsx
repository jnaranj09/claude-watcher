// The empty body draws an icon, not a text glyph: a tinted 48 dp image that TalkBack skips, with the
// line under it as the only thing read.
import { act, create, type ReactTestRenderer } from 'react-test-renderer'
import { describe, expect, it } from 'vitest'
import { EmptyState } from './EmptyState'
import { darkColors, size } from './tokens'
;(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true

async function render(icon: 'idle' | 'noAnswer'): Promise<ReactTestRenderer> {
  let tree: ReactTestRenderer | undefined
  await act(async () => {
    tree = create(<EmptyState icon={icon} text="Nothing here" />)
  })
  return tree as ReactTestRenderer
}

describe('EmptyState', () => {
  it.each(['idle', 'noAnswer'] as const)(
    'renders the %s icon as a hidden, tinted 48 dp image',
    async (icon) => {
      const image = (await render(icon)).root.findByType('Image' as never)
      expect(image.props.accessible).toBe(false)
      expect(image.props.importantForAccessibility).toBe('no')
      expect(image.props.style).toMatchObject({
        width: 48,
        height: 48,
        tintColor: darkColors.onVar
      })
      expect(size.emptyIcon).toBe(48)
    }
  )

  it('the line is the only text: no glyph, no circle', async () => {
    const texts = (await render('idle')).root
      .findAll((n) => String(n.type) === 'Text')
      .map((n) => [n.props.children].flat().join(''))
    expect(texts).toEqual(['Nothing here'])
  })
})
