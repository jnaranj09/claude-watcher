// The Past row's `Read` button wears the chat icon (the Chat view it opens), not the Attach
// sheet's Files glyph. The test stub gives every PNG the same value, so the icon is pinned by the
// import the screen makes.
/// <reference types="node" />
import { readFileSync } from 'node:fs'
import { describe, expect, it } from 'vitest'

const source = readFileSync(new URL('./PastSessionsScreen.tsx', import.meta.url), 'utf8')

describe('Past row Read icon', () => {
  it('uses assets/icons/chat.png and not file.png', () => {
    expect(source).toContain("from '../../assets/icons/chat.png'")
    expect(source).not.toContain('icons/file.png')
    expect(source).toMatch(/icon=\{chatPng\}\s+label=\{WORDS\.readSession/)
  })
})
