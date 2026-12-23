// The cap of `queued` on the wire (spec 2026-12-23 phone chat composer): both ends refuse more.
import { expect, it } from 'vitest'
import { CHAT_QUEUED_MAX, ChatPageSchema } from './chat'

const page = (count: number): unknown => ({
  sessionId: '0f230000-0000-4000-8000-0000000000aa',
  items: [],
  earlier: null,
  gap: false,
  queued: Array.from({ length: count }, (_, i) => `m${i}`)
})

it('a page holds at most CHAT_QUEUED_MAX queued texts', () => {
  expect(ChatPageSchema.safeParse(page(CHAT_QUEUED_MAX)).success).toBe(true)
  expect(ChatPageSchema.safeParse(page(CHAT_QUEUED_MAX + 1)).success).toBe(false)
})
