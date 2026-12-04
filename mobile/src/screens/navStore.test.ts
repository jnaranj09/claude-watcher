import { beforeEach, describe, expect, it } from 'vitest'
import { parseTerminalLink, useNavStore } from './navStore'

describe('parseTerminalLink', () => {
  it('reads the terminal id of an alert link', () => {
    expect(parseTerminalLink('claudewatcher://terminal/abc-123')).toBe('abc-123')
    expect(parseTerminalLink('claudewatcher://terminal/a%20b')).toBe('a b')
  })

  it.each([
    'https://example.com/terminal/abc',
    'claudewatcher://other/abc',
    'claudewatcher://terminal/',
    'claudewatcher://terminal/a/b',
    'claudewatcher://terminal/%E0%A4%A',
    `claudewatcher://terminal/${'x'.repeat(201)}`
  ])('ignores %s', (url) => {
    expect(parseTerminalLink(url)).toBeNull()
  })
})

describe('navigation', () => {
  beforeEach(() => useNavStore.setState({ route: { name: 'list' } }))

  it('opens a terminal and goes back to the list', () => {
    useNavStore.getState().open('t1')
    expect(useNavStore.getState().route).toEqual({ name: 'terminal', terminalId: 't1' })
    useNavStore.getState().back()
    expect(useNavStore.getState().route).toEqual({ name: 'list' })
  })

  it('past() routes to the past screen and back() returns to the list', () => {
    useNavStore.getState().past()
    expect(useNavStore.getState().route).toEqual({ name: 'past' })
    useNavStore.getState().back()
    expect(useNavStore.getState().route).toEqual({ name: 'list' })
  })
})
