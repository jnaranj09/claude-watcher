// The compose box's model (spec 2026-11-27-file-transfer §1 "Compose box rules"): Send waits for
// every upload, the message is the done paths in pick order then the words, a path with a space
// is quoted (macOS userData), and each terminal has its own box.
import { beforeEach, describe, expect, it, vi } from 'vitest'
import type { UploadResult } from '../connection/files'
import {
  canSend,
  composeFor,
  failureLine,
  message,
  progressText,
  startUploads,
  useComposeStore
} from './composeModel'

const item = (id: string): { id: string; name: string; size: number } => ({
  id,
  name: `${id}.png`,
  size: 10
})

beforeEach(() => {
  useComposeStore.setState({ boxes: {} })
})

describe('canSend', () => {
  it('is false with nothing done', () => {
    const box = composeFor('t1')
    expect(box.canSend()).toBe(false)
    box.add(item('a'))
    expect(composeFor('t1').canSend()).toBe(false)
  })

  it('is false while any item is still uploading', () => {
    const box = composeFor('t1')
    box.add(item('a'))
    box.add(item('b'))
    box.done('a', '/a/x.png')
    expect(composeFor('t1').canSend()).toBe(false)
    box.done('b', '/a/y.pdf')
    expect(composeFor('t1').canSend()).toBe(true)
  })

  it('a failed item does not block the done ones', () => {
    const box = composeFor('t1')
    box.add(item('a'))
    box.add(item('b'))
    box.done('a', '/a/x.png')
    box.fail('b', 'internal')
    expect(composeFor('t1').canSend()).toBe(true)
  })
})

describe('message', () => {
  it('is the done paths in pick order, one space apart, then a space and the text', () => {
    const box = composeFor('t1')
    box.add(item('a'))
    box.add(item('b'))
    box.done('b', '/a/y.pdf')
    box.done('a', '/a/x.png')
    box.setText('hi')
    expect(composeFor('t1').message()).toBe('/a/x.png /a/y.pdf hi')
  })

  it('wraps a path that holds whitespace in double quotes', () => {
    const box = composeFor('t1')
    box.add(item('a'))
    box.done('a', '/Users/u/Library/Application Support/x.png')
    expect(composeFor('t1').message()).toBe('"/Users/u/Library/Application Support/x.png"')
  })

  it('leaves a failed item out', () => {
    const box = composeFor('t1')
    box.add(item('a'))
    box.add(item('b'))
    box.done('a', '/a/x.png')
    box.fail('b', 'disk_full')
    box.setText('look')
    expect(composeFor('t1').message()).toBe('/a/x.png look')
  })

  it('the pure helpers agree with the bound ones', () => {
    const box = composeFor('t1')
    box.add(item('a'))
    box.done('a', '/a/x.png')
    const state = useComposeStore.getState().boxes.t1
    expect(state === undefined ? null : [canSend(state), message(state)]).toEqual([
      true,
      '/a/x.png'
    ])
  })
})

describe('the box', () => {
  it('records progress on its item', () => {
    const box = composeFor('t1')
    box.add(item('a'))
    box.progress('a', 4, 10)
    expect(composeFor('t1').items[0]).toMatchObject({ state: 'uploading', sent: 4, total: 10 })
  })

  it('remove drops one item', () => {
    const box = composeFor('t1')
    box.add(item('a'))
    box.add(item('b'))
    box.remove('a')
    expect(composeFor('t1').items.map((i) => i.id)).toEqual(['b'])
  })

  it('clear empties it', () => {
    const box = composeFor('t1')
    box.add(item('a'))
    box.setText('x')
    box.clear()
    expect(composeFor('t1').items).toEqual([])
    expect(composeFor('t1').text).toBe('')
  })

  it('boxes of two terminals stay apart', () => {
    composeFor('t1').add(item('a'))
    composeFor('t2').setText('other')
    expect(composeFor('t1').items.map((i) => i.id)).toEqual(['a'])
    expect(composeFor('t1').text).toBe('')
    expect(composeFor('t2').items).toEqual([])
    expect(composeFor('t2').text).toBe('other')
    composeFor('t2').clear()
    expect(composeFor('t1').items).toHaveLength(1)
  })
})

describe('startUploads', () => {
  it('adds each file, reports progress, and ends done with the path', async () => {
    const upload = vi.fn(
      (
        f: { name: string },
        _terminalId: string,
        onProgress: (s: number, t: number) => void
      ): Promise<UploadResult> => {
        onProgress(5, 10)
        return Promise.resolve({ ok: true, path: `/up/${f.name}` })
      }
    )
    await startUploads(
      't1',
      [
        { uri: 'file:///a', name: 'a.png', size: 10 },
        { uri: 'file:///b', name: 'b.pdf', size: null }
      ],
      upload
    )
    expect(upload.mock.calls.map((c) => c[1])).toEqual(['t1', 't1'])
    expect(composeFor('t1').message()).toBe('/up/a.png /up/b.pdf')
    expect(composeFor('t1').items.map((i) => [i.name, i.state, i.sent])).toEqual([
      ['a.png', 'done', 5],
      ['b.pdf', 'done', 5]
    ])
  })

  it('a refused upload is failed with its code', async () => {
    await startUploads('t1', [{ uri: 'file:///a', name: 'a', size: 1 }], () =>
      Promise.resolve({ ok: false, code: 'too_large' })
    )
    expect(composeFor('t1').items[0]).toMatchObject({ state: 'failed', code: 'too_large' })
  })

  it('clear aborts the uploads still running in that box only', async () => {
    const signals: AbortSignal[] = []
    const upload = (
      _f: unknown,
      _t: string,
      _p: unknown,
      signal: AbortSignal
    ): Promise<UploadResult> => {
      signals.push(signal)
      return new Promise(() => undefined)
    }
    void startUploads('t1', [{ uri: 'file:///a', name: 'a', size: 1 }], upload)
    void startUploads('t2', [{ uri: 'file:///b', name: 'b', size: 1 }], upload)
    composeFor('t1').clear()
    expect(signals.map((s) => s.aborted)).toEqual([true, false])
  })

  it('an upload ending after its box was cleared adds nothing back', async () => {
    let finish: (r: UploadResult) => void = () => undefined
    const running = startUploads(
      't1',
      [{ uri: 'file:///a', name: 'a', size: 1 }],
      () => new Promise<UploadResult>((r) => (finish = r))
    )
    composeFor('t1').clear()
    finish({ ok: true, path: '/up/a' })
    await running
    expect(composeFor('t1').items).toEqual([])
  })
})

describe('the words', () => {
  it('progress is MB with one decimal under 10 MB', () => {
    const MB = 1024 * 1024
    expect(progressText(12 * MB, 20 * MB)).toBe('12 of 20 MB')
    expect(progressText(0.5 * MB, 2.25 * MB)).toBe('0.5 of 2.3 MB')
  })

  it.each([
    ['too_large', 'The file is too large (50 MB max).'],
    ['terminal_not_found', 'That session is no longer running.'],
    ['disk_full', "The desktop's disk is full."],
    ['name_invalid', 'Could not upload the file.'],
    ['internal', 'Could not upload the file.'],
    ['no_answer', 'Could not upload the file.']
  ] as const)('a %s failure reads %s', (code, line) => {
    expect(failureLine(code)).toBe(line)
  })
})
