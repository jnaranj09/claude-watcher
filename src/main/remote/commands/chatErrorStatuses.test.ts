// The chat service can answer 500 `internal` (chat/chatPage.ts), so both remote chat commands declare it.
import { describe, expect, it } from 'vitest'
import { chatItemCommand } from './chatItem'
import { chatPageCommand } from './chatPage'

describe('remote chat commands declare every status the service can return', () => {
  it('chat.page declares 500', () => {
    expect(chatPageCommand.errorStatuses).toContain(500)
  })
  it('chat.item declares 500', () => {
    expect(chatItemCommand.errorStatuses).toContain(500)
  })
})
