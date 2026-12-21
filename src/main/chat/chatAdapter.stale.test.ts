// Ruling H (F17 Task 4 review): `buildPage` says `stale` only when the start uuid it was given is
// in no line before the lines run out (Task 5 refuses that cursor with `cursor_stale`). A found
// start whose parent is missing, and an oversize line met before the start, are gap pages, never
// stale. Fixtures from the locked builder.
import { describe, expect, it } from 'vitest'
import { CHAT_PAGE_BYTES_MAX, CHAT_PAGE_READ_MAX } from '../../shared/remote/chat'
import { buildPage, createLexCache } from './chatAdapter'
import { Lexer } from './chatAdapter/marked'
import {
  assistantText,
  linesBackward,
  nextUuid,
  transcriptOf,
  user,
  type Built
} from './test/transcriptBuilder'

const LINE_MAX = 2000

async function pageFrom(lines: readonly Built[], uuid: string): ReturnType<typeof buildPage> {
  return buildPage(
    linesBackward(transcriptOf(lines), { lineMax: LINE_MAX }),
    { uuid },
    {
      readMax: CHAT_PAGE_READ_MAX,
      pageBytesMax: CHAT_PAGE_BYTES_MAX,
      seams: { lexer: (src) => new Lexer().lex(src), clock: () => 0, lexCache: createLexCache() },
      onSkipped: () => undefined,
      onLexFailed: () => undefined
    }
  )
}

describe('buildPage: a stale start (Ruling H)', () => {
  it('a start uuid that no line carries is stale', async () => {
    const first = user('hello', { parentUuid: null })
    const lines = [first, assistantText('hi', { parentUuid: first.uuid })]
    const page = await pageFrom(lines, nextUuid())
    expect(page).toMatchObject({ items: [], earlier: null, stale: true })
  })

  it('a found start whose parent is missing is a gap page, not stale', async () => {
    const orphan = assistantText('an answer', { parentUuid: nextUuid() })
    const page = await pageFrom([orphan], orphan.uuid)
    expect(page.items.map((i) => i.kind)).toEqual(['answer'])
    expect(page).toMatchObject({ earlier: null, gap: true, stale: false })
  })

  it('an oversize line before the start is a gap page, not stale', async () => {
    const first = user('hello', { parentUuid: null })
    const big = assistantText('b'.repeat(LINE_MAX + 100), { parentUuid: first.uuid })
    const page = await pageFrom([first, big], first.uuid)
    expect(page).toMatchObject({ items: [], earlier: null, gap: true, stale: false })
  })
})
