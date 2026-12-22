// Guard (spec 2026-12-21 "The input-line reader"): every claude version the send is tested on has
// its folder of real captures, and every capture folder is a tested version. A new claude minor
// gets captures before it joins `SEND_TESTED_CLAUDE`.
import { describe, it, expect } from 'vitest'
import { existsSync, readdirSync } from 'node:fs'
import { join } from 'node:path'
import { SEND_TESTED_CLAUDE } from './constants'

const FIXTURES = join(__dirname, '__fixtures__')
const READER_FIXTURES = [
  'empty',
  'placeholder',
  'suggested-prompt',
  'draft',
  'multiline-draft',
  'working-empty',
  'permission-dialog',
  'dialog-with-draft',
  'slash-list',
  'shell-mode',
  'marker-in-output',
  'ours-pasted'
] as const

describe('SEND_TESTED_CLAUDE has its captures', () => {
  it.each([...SEND_TESTED_CLAUDE])('%s has a folder with every reader fixture', (version) => {
    const dir = join(FIXTURES, version)
    expect(existsSync(dir)).toBe(true)
    const missing = READER_FIXTURES.filter((name) => !existsSync(join(dir, `${name}.bin`)))
    expect(missing).toEqual([])
    expect(existsSync(join(dir, 'README.md'))).toBe(true)
  })

  it('every capture folder is a tested version', () => {
    const folders = readdirSync(FIXTURES, { withFileTypes: true })
      .filter((e) => e.isDirectory())
      .map((e) => e.name)
      .sort()
    expect(folders).toEqual([...SEND_TESTED_CLAUDE].sort())
  })
})
