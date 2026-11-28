// The Files from Claude sheet (mockup G): one row per offer of this terminal. A row shows
// `Download`, then a progress bar with ✕ while it runs, then `Open` with `Saved to Downloads`. An
// expired row says `Expired after 24 h` and has no button. A failed download shows its one line,
// and an Open the chooser refuses shows `Could not open the file.`.
import { act, create, type ReactTestRenderer } from 'react-test-renderer'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import type { FileOffer } from '@shared/remote/files'
import type { DownloadResult } from '../connection/files'
import { createFakeFilesNative, type FakeFilesNative } from '../connection/fakeFilesNative'
import { FilesSheet } from './FilesSheet'
import { applyOffers, setFilesNative, useOffersStore } from './offersStore'
;(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true

const dl = vi.hoisted(() => ({
  resolve: null as null | ((r: DownloadResult) => void),
  progress: null as null | ((d: number, t: number) => void),
  aborted: false
}))

vi.mock('../connection/files', () => ({
  downloadOffer: (
    _o: unknown,
    onProgress: (d: number, t: number) => void,
    signal: AbortSignal,
    native: { saveToDownloads: (c: string, n: string, m: string) => Promise<string> }
  ) => {
    dl.progress = onProgress
    signal.addEventListener('abort', () => (dl.aborted = true))
    return new Promise<DownloadResult>((resolve) => {
      dl.resolve = (r) =>
        r.ok
          ? void native.saveToDownloads('file:///c/x', 'x', 'text/plain').then(
              (contentUri) => resolve({ ok: true, contentUri, mime: 'text/plain' }),
              () => resolve({ ok: false, code: 'no_answer' })
            )
          : resolve(r)
    })
  }
}))

const offer = (n: number, over: Partial<FileOffer> = {}): FileOffer => ({
  id: n.toString(16).padStart(32, '0'),
  terminalId: 't1',
  name: `f${n}.txt`,
  size: 12 * 1024,
  offeredAt: Date.now(),
  state: 'open',
  ...over
})

let native: FakeFilesNative

async function open(): Promise<ReactTestRenderer> {
  let tree: ReactTestRenderer | undefined
  await act(async () => {
    tree = create(<FilesSheet visible terminalId="t1" onClose={() => undefined} />)
  })
  return tree as ReactTestRenderer
}

const texts = (tree: ReactTestRenderer): string[] =>
  tree.root.findAll((n) => String(n.type) === 'Text').map((n) => [n.props.children].flat().join(''))

const buttons = (tree: ReactTestRenderer, label: string) =>
  tree.root.findAll(
    (n) =>
      String(n.type) === 'Pressable' &&
      typeof n.props.accessibilityLabel === 'string' &&
      n.props.accessibilityLabel.startsWith(label)
  )

const bars = (tree: ReactTestRenderer) =>
  tree.root.findAll((n) => String(n.type) === 'View' && n.props.accessibilityRole === 'progressbar')

beforeEach(() => {
  dl.resolve = null
  dl.progress = null
  dl.aborted = false
  applyOffers([])
  useOffersStore.setState({ offers: [], downloads: {} })
  native = createFakeFilesNative()
  setFilesNative(native)
})

describe('FilesSheet', () => {
  it('is titled Files from Claude and lists only this terminal`s offers', async () => {
    applyOffers([offer(1), offer(2, { terminalId: 't2' })])
    const tree = await open()
    expect(texts(tree)).toContain('Files from Claude')
    expect(texts(tree)).toContain('f1.txt')
    expect(texts(tree)).not.toContain('f2.txt')
    expect(texts(tree)).toContain('12 KB · Now')
  })

  it('a row shows Download, then a bar with ✕, then Open and Saved to Downloads', async () => {
    applyOffers([offer(1)])
    const tree = await open()
    expect(buttons(tree, 'Download')).toHaveLength(1)
    expect(bars(tree)).toHaveLength(0)

    await act(async () => buttons(tree, 'Download')[0]?.props.onPress())
    expect(buttons(tree, 'Download')).toHaveLength(0)
    expect(bars(tree)).toHaveLength(1)
    expect(buttons(tree, 'Cancel')).toHaveLength(1)
    await act(async () => dl.progress?.(6 * 1024, 12 * 1024))
    expect(texts(tree)).toContain('50%')

    await act(async () => dl.resolve?.({ ok: true, contentUri: 'unused' }))
    expect(bars(tree)).toHaveLength(0)
    expect(buttons(tree, 'Open')).toHaveLength(1)
    expect(texts(tree)).toContain('Saved to Downloads · 12 KB')
  })

  it('✕ cancels the download and the row offers Download again', async () => {
    applyOffers([offer(1)])
    const tree = await open()
    await act(async () => buttons(tree, 'Download')[0]?.props.onPress())
    await act(async () => buttons(tree, 'Cancel')[0]?.props.onPress())
    expect(dl.aborted).toBe(true)
    expect(bars(tree)).toHaveLength(0)
    expect(buttons(tree, 'Download')).toHaveLength(1)
  })

  it('Open hands the saved file to the chooser', async () => {
    applyOffers([offer(1)])
    const tree = await open()
    await act(async () => buttons(tree, 'Download')[0]?.props.onPress())
    await act(async () => dl.resolve?.({ ok: true, contentUri: 'unused' }))
    await act(async () => buttons(tree, 'Open')[0]?.props.onPress())
    expect(native.opened).toEqual([
      { contentUri: 'content://media/external/downloads/1', mime: 'text/plain' }
    ])
    expect(texts(tree)).not.toContain('Could not open the file.')
  })

  it('an Open the chooser refuses shows Could not open the file.', async () => {
    applyOffers([offer(1)])
    const tree = await open()
    await act(async () => buttons(tree, 'Download')[0]?.props.onPress())
    await act(async () => dl.resolve?.({ ok: true, contentUri: 'unused' }))
    native.openResult = false
    await act(async () => buttons(tree, 'Open')[0]?.props.onPress())
    expect(texts(tree)).toContain('Could not open the file.')
  })

  it('an expired row says Expired after 24 h and has no button', async () => {
    applyOffers([offer(1, { state: 'expired' })])
    const tree = await open()
    expect(texts(tree)).toContain('Expired after 24 h')
    expect(buttons(tree, 'Download')).toHaveLength(0)
    expect(buttons(tree, 'Open')).toHaveLength(0)
  })

  it('a failed download shows Could not download the file. and offers Download again', async () => {
    applyOffers([offer(1)])
    const tree = await open()
    await act(async () => buttons(tree, 'Download')[0]?.props.onPress())
    await act(async () => dl.resolve?.({ ok: false, code: 'no_answer' }))
    expect(texts(tree)).toContain('Could not download the file.')
    expect(buttons(tree, 'Download')).toHaveLength(1)
  })

  it('a save to Downloads that rejects (below Android 10) shows Could not download the file.', async () => {
    native.saveError = new Error('ERR_DOWNLOADS_UNSUPPORTED')
    applyOffers([offer(1)])
    const tree = await open()
    await act(async () => buttons(tree, 'Download')[0]?.props.onPress())
    await act(async () => dl.resolve?.({ ok: true, contentUri: 'unused' }))
    expect(texts(tree)).toContain('Could not download the file.')
  })

  it('a file gone from the desktop (410) shows That file no longer exists.', async () => {
    applyOffers([offer(1)])
    const tree = await open()
    await act(async () => buttons(tree, 'Download')[0]?.props.onPress())
    await act(async () => dl.resolve?.({ ok: false, code: 'file_gone' }))
    expect(texts(tree)).toContain('That file no longer exists.')
  })
})

describe('FilesSheet: a saved offer that expires', () => {
  it('keeps Open and its saved line; only an unsaved expired row is greyed with no button', async () => {
    applyOffers([offer(1), offer(2)])
    const tree = await open()
    await act(async () => buttons(tree, 'Download, f1.txt')[0]?.props.onPress())
    await act(async () => dl.resolve?.({ ok: true, contentUri: 'unused', mime: 'text/plain' }))
    await act(async () =>
      applyOffers([offer(1, { state: 'expired' }), offer(2, { state: 'expired' })])
    )
    expect(buttons(tree, 'Open, f1.txt')).toHaveLength(1)
    expect(texts(tree)).toContain('Saved to Downloads · 12 KB')
    expect(texts(tree).filter((t) => t === 'Expired after 24 h')).toHaveLength(1)
    expect(buttons(tree, 'Download')).toHaveLength(0)
  })
})
