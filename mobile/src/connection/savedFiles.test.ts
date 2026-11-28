// The saved-files record (owner report 2026-11-28): read fail-closed, never its text in a log.
import { afterEach, describe, expect, it, vi } from 'vitest'
import { loadSaved, writeSaved, type SavedDisk } from './savedFiles'

vi.mock('expo-file-system/legacy', () => ({ documentDirectory: null }))

const ID = 'a'.repeat(32)
const GOOD = { [ID]: { contentUri: 'content://media/external/downloads/7', mime: 'x/y' } }

const disk = (text: string | null): SavedDisk & { written: string[] } => {
  const written: string[] = []
  return {
    written,
    read: () => Promise.resolve(text),
    write: (t) => (written.push(t), Promise.resolve())
  }
}

afterEach(() => {
  vi.restoreAllMocks()
})

describe('loadSaved', () => {
  it('gives back what writeSaved wrote', async () => {
    const d = disk(null)
    await writeSaved(d, GOOD)
    expect(await loadSaved(disk(d.written[0] ?? null))).toEqual(GOOD)
  })

  it('no file is an empty record, with no log', async () => {
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => undefined)
    expect(await loadSaved(disk(null))).toEqual({})
    expect(warn).not.toHaveBeenCalled()
  })

  it.each([
    ['not JSON', '{oops'],
    ['a bad id', JSON.stringify({ x: GOOD[ID] })],
    [
      'a URI that is not content://',
      JSON.stringify({ [ID]: { contentUri: 'file:///x', mime: 'x/y' } })
    ],
    ['an extra key', JSON.stringify({ [ID]: { ...GOOD[ID], extra: 1 } })]
  ])('%s is an empty record and logs the code only', async (_name, text) => {
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => undefined)
    expect(await loadSaved(disk(text))).toEqual({})
    expect(warn).toHaveBeenCalledWith('[files] code=saved_files_corrupt')
  })

  it('a read that throws is an empty record', async () => {
    vi.spyOn(console, 'warn').mockImplementation(() => undefined)
    expect(
      await loadSaved({
        read: () => Promise.reject(new Error('x')),
        write: () => Promise.resolve()
      })
    ).toEqual({})
  })
})

describe('writeSaved', () => {
  it('a write that throws logs its code and does not reject', async () => {
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => undefined)
    await writeSaved(
      { read: () => Promise.resolve(null), write: () => Promise.reject(new Error('x')) },
      GOOD
    )
    expect(warn).toHaveBeenCalledWith('[files] code=saved_files_write_failed')
  })
})
