// The attach source sheet (mockup B): the recent-photos row only when the photo permission is
// already granted (opening never asks for the library), `Attach <n>` for the selected photos, and
// the three source rows. A picker failure shows the upload failure line; a cancel does nothing.
import { act, create, type ReactTestRenderer } from 'react-test-renderer'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import { AttachSheet } from './AttachSheet'
;(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true

const lib = vi.hoisted(() => ({
  granted: false,
  requested: 0,
  documents: null as null | (() => Promise<unknown>)
}))

vi.mock('expo-media-library/legacy', () => ({
  getPermissionsAsync: () => Promise.resolve({ granted: lib.granted }),
  requestPermissionsAsync: () => {
    lib.requested += 1
    return Promise.resolve({ granted: true })
  },
  getAssetsAsync: () =>
    Promise.resolve({
      assets: [
        { id: '1', uri: 'file:///dcim/a.jpg', filename: 'a.jpg' },
        { id: '2', uri: 'file:///dcim/b.jpg', filename: 'b.jpg' }
      ]
    })
}))
vi.mock('expo-image-picker', () => ({
  launchImageLibraryAsync: () => Promise.resolve({ canceled: true, assets: null }),
  requestCameraPermissionsAsync: () => Promise.resolve({ granted: false }),
  launchCameraAsync: () => Promise.reject(new Error('unreachable'))
}))
vi.mock('expo-document-picker', () => ({
  getDocumentAsync: () => (lib.documents as () => Promise<unknown>)()
}))

let picked: unknown[] = []

async function open(): Promise<ReactTestRenderer> {
  let tree: ReactTestRenderer | undefined
  await act(async () => {
    tree = create(<AttachSheet visible onClose={vi.fn()} onPick={(f) => picked.push(f)} />)
  })
  return tree as ReactTestRenderer
}

const pressable = (tree: ReactTestRenderer, label: string) =>
  tree.root.find((n) => String(n.type) === 'Pressable' && n.props.accessibilityLabel === label)
const labels = (tree: ReactTestRenderer): unknown[] =>
  tree.root.findAll((n) => String(n.type) === 'Pressable').map((n) => n.props.accessibilityLabel)
const texts = (tree: ReactTestRenderer): string[] =>
  tree.root.findAll((n) => String(n.type) === 'Text').map((n) => [n.props.children].flat().join(''))

beforeEach(() => {
  lib.granted = false
  lib.requested = 0
  lib.documents = () =>
    Promise.resolve({
      canceled: false,
      assets: [{ uri: 'file:///cache/r.pdf', name: 'r.pdf', size: 3 }]
    })
  picked = []
})

describe('AttachSheet', () => {
  it('has the three source rows under the Attach title', async () => {
    const tree = await open()
    expect(texts(tree)).toContain('Attach')
    expect(labels(tree)).toEqual(expect.arrayContaining(['All photos', 'Camera', 'Files']))
  })

  it('without the photo permission shows no recent row and never asks for it', async () => {
    const tree = await open()
    expect(labels(tree)).not.toContain('a.jpg')
    expect(lib.requested).toBe(0)
  })

  it('with the permission shows recent photos; selecting two offers Attach 2', async () => {
    lib.granted = true
    const tree = await open()
    await act(async () => pressable(tree, 'a.jpg').props.onPress())
    await act(async () => pressable(tree, 'b.jpg').props.onPress())
    expect(pressable(tree, 'a.jpg').props.accessibilityState.checked).toBe(true)
    await act(async () => pressable(tree, 'Attach 2').props.onPress())
    expect(picked).toEqual([
      [
        { uri: 'file:///dcim/a.jpg', name: 'a.jpg', size: null },
        { uri: 'file:///dcim/b.jpg', name: 'b.jpg', size: null }
      ]
    ])
  })

  it('Files hands back the picked documents', async () => {
    const tree = await open()
    await act(async () => pressable(tree, 'Files').props.onPress())
    expect(picked).toEqual([[{ uri: 'file:///cache/r.pdf', name: 'r.pdf', size: 3 }]])
  })

  it('a cancelled picker hands back nothing and shows no failure', async () => {
    const tree = await open()
    await act(async () => pressable(tree, 'All photos').props.onPress())
    expect(picked).toEqual([])
    expect(texts(tree)).not.toContain('Could not upload the file.')
  })

  it('a picker that fails, or a refused camera, shows the upload failure line', async () => {
    lib.documents = () => Promise.reject(new Error('boom'))
    const tree = await open()
    await act(async () => pressable(tree, 'Files').props.onPress())
    expect(texts(tree)).toContain('Could not upload the file.')
    const again = await open()
    await act(async () => pressable(again, 'Camera').props.onPress())
    expect(texts(again)).toContain('Could not upload the file.')
    expect(picked).toEqual([])
  })
})
