import type { Terminal } from '@xterm/xterm'
import { describe, it, expect, vi, type Mock } from 'vitest'
import { REMOTE_TERMS } from '../copy/terms'
import { createPathLinkProvider, findPathCandidates } from './pathLinks'

const texts = (line: string): string[] => findPathCandidates(line).map((c) => c.text)

describe('findPathCandidates', () => {
  it('drops the wrapping punctuation', () => {
    const [c] = findPathCandidates('see (src/a.ts).')
    expect(c).toEqual({ text: 'src/a.ts', start: 5, end: 13 })
  })
  it('keeps a :line:col suffix in the text', () => {
    expect(texts('at src/a.ts:42:7 now')).toEqual(['src/a.ts:42:7'])
    expect(texts('src/a.ts:42')).toEqual(['src/a.ts:42'])
  })
  it('matches absolute, home and relative paths', () => {
    expect(texts('/home/u/r.pdf ~/x ./out/x.png')).toEqual(['/home/u/r.pdf', '~/x', './out/x.png'])
  })
  it('leaves URLs to the web-links addon', () => {
    expect(texts('https://x.io/a.ts')).toEqual([])
  })
  it('ignores plain words and versions', () => {
    expect(texts('hello v1.2 1.5 world')).toEqual([])
  })
  it('caps a line at 20 candidates', () => {
    expect(
      findPathCandidates(Array.from({ length: 30 }, (_, i) => `a/${i}.ts`).join(' '))
    ).toHaveLength(20)
  })
})

function fakeTerm(line: string): Terminal {
  return {
    buffer: { active: { getLine: () => ({ translateToString: () => line }) } }
  } as unknown as Terminal
}

type OpenResult = { ok: true; how: 'opened' } | { ok: false; code: 'file_not_found' }

interface Setup {
  provider: ReturnType<typeof createPathLinkProvider>
  check: Mock<(id: string, c: string[]) => Promise<number[]>>
  open: Mock<() => Promise<OpenResult>>
  guard: { hover: Mock<(t: string) => void>; leave: Mock<() => void> }
  toastError: Mock<(m: string) => void>
}

function setup(opts: { line?: string; open?: () => Promise<OpenResult> }): Setup {
  const check = vi.fn((_id: string, c: string[]) => Promise.resolve(c.length > 0 ? [0] : []))
  const open = vi.fn(
    opts.open ?? (() => Promise.resolve({ ok: true as const, how: 'opened' as const }))
  )
  const guard = { hover: vi.fn(), leave: vi.fn() }
  const toastError = vi.fn()
  const provider = createPathLinkProvider(
    fakeTerm(opts.line ?? 'ok src/a.ts and nope/b.ts'),
    't-1',
    {
      check,
      open,
      guard,
      toastError,
      isMac: false
    }
  )
  return { provider, check, open, guard, toastError }
}

const provide = (p: Setup['provider']): Promise<{ text: string; range: unknown }[] | undefined> =>
  new Promise<{ text: string; range: unknown }[] | undefined>((res) => p.provideLinks(1, res))

describe('createPathLinkProvider', () => {
  it('links only the existing path, one check call per line', async () => {
    const { provider, check } = setup({})
    const links = await provide(provider)
    expect(check).toHaveBeenCalledTimes(1)
    expect(check).toHaveBeenCalledWith('t-1', ['src/a.ts', 'nope/b.ts'])
    expect(links?.map((l) => l.text)).toEqual(['src/a.ts'])
    expect(links?.[0]?.range).toEqual({ start: { x: 4, y: 1 }, end: { x: 11, y: 1 } })
  })
  it('undefined when no candidate or the check rejects', async () => {
    expect(await provide(setup({ line: 'hello' }).provider)).toBeUndefined()
    const s = setup({})
    s.check.mockRejectedValueOnce(new Error('x'))
    expect(await provide(s.provider)).toBeUndefined()
  })
  it('Ctrl+click opens; a plain click does not', async () => {
    const s = setup({})
    const [link] = (await provide(s.provider)) as unknown as {
      activate: (e: MouseEvent, t: string) => void
      hover: (e: MouseEvent, t: string) => void
      leave: () => void
    }[]
    link?.activate({ ctrlKey: false, metaKey: false } as MouseEvent, 'src/a.ts')
    expect(s.open).not.toHaveBeenCalled()
    link?.activate({ ctrlKey: true, metaKey: false } as MouseEvent, 'src/a.ts')
    expect(s.open).toHaveBeenCalledWith('t-1', 'src/a.ts')
    link?.hover({} as MouseEvent, 'src/a.ts')
    expect(s.guard.hover).toHaveBeenCalledWith('src/a.ts')
    link?.leave()
    expect(s.guard.leave).toHaveBeenCalled()
  })
  it('toasts fileGone on file_not_found and fileOpenFailed on a rejection', async () => {
    const gone = setup({ open: () => Promise.resolve({ ok: false, code: 'file_not_found' }) })
    await provider_open(gone)
    await vi.waitFor(() => expect(gone.toastError).toHaveBeenCalledWith(REMOTE_TERMS.fileGone))
    const bad = setup({ open: () => Promise.reject(new Error('boom')) })
    await provider_open(bad)
    await vi.waitFor(() => expect(bad.toastError).toHaveBeenCalledWith(REMOTE_TERMS.fileOpenFailed))
  })
})

async function provider_open(s: Setup): Promise<void> {
  const [link] = (await provide(s.provider)) as unknown as {
    activate: (e: MouseEvent, t: string) => void
  }[]
  link?.activate({ ctrlKey: true, metaKey: false } as MouseEvent, 'src/a.ts')
}
