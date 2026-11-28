// The share screen's flow (spec 2026-11-27-file-transfer "Share flow (E)"): another app shares a
// file, the phone asks `Send to which session?` with the sessions grouped `Needs you` / `Working` /
// `Idle` in board order, and `Upload to <session>` puts each file into that terminal's compose box
// and opens it. Disconnected: the connection notice and no list. Back drops the share and its cache
// copies; each copy is also dropped once its upload ends.
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import type { RemoteSession } from '@shared/remote/protocol'
import type { UploadResult } from '../connection/files'
import { releaseCopy } from '../connection/cacheCopy'
import { createFakeFilesNative, type FakeFilesNative } from '../connection/fakeFilesNative'
import type { SharedFile } from '../connection/filesNative'
import { useBoardStore } from './boardStore'
import { composeFor, setCopyReleaser, useComposeStore } from './composeModel'
import { useNavStore } from './navStore'
import { cancelShare, shareView, takeShares, uploadShared, watchShareRoute } from './shareFlow'

const CACHE = 'file:///data/user/0/app/cache/'

function card(over: Partial<RemoteSession> & { id: string }): RemoteSession {
  return {
    sessionName: over.id,
    projectPath: '/p',
    status: 'Working',
    column: 'working',
    enteredColumnAt: 1,
    pid: 1,
    workspaceId: 'w1',
    tagIds: [],
    terminalId: `t-${over.id}`,
    ...over
  }
}

const shared = (n: number, over: Partial<SharedFile> = {}): SharedFile => ({
  uri: `${CACHE}shared/${n}-f${n}.pdf`,
  name: `f${n}.pdf`,
  size: 10,
  mime: 'application/pdf',
  ...over
})

let native: FakeFilesNative
let unwatch: () => void = () => undefined

beforeEach(() => {
  useBoardStore.getState().clear()
  useComposeStore.setState({ boxes: {} })
  useNavStore.setState({ route: { name: 'list' } })
  native = createFakeFilesNative()
  setCopyReleaser(
    (uri) => void releaseCopy(uri, { cacheDir: CACHE, native, deleteFile: () => Promise.resolve() })
  )
  unwatch = watchShareRoute()
})

afterEach(() => {
  unwatch()
  setCopyReleaser(null)
})

describe('shareView', () => {
  it('groups the sessions Needs you / Working / Idle, in board order, across workspaces', () => {
    const sessions = Object.fromEntries(
      [
        card({ id: 'idle-old', column: 'idle', status: 'Idle', enteredColumnAt: 1 }),
        card({ id: 'work', column: 'working', workspaceId: 'w2' }),
        card({ id: 'needs', column: 'needs-you', status: 'NeedsPermission' }),
        card({ id: 'idle-new', column: 'idle', status: 'Idle', enteredColumnAt: 5 })
      ].map((s) => [s.id, s])
    )
    const view = shareView('connected', sessions)
    expect(view.kind).toBe('list')
    if (view.kind !== 'list') return
    expect(view.groups.map((g) => [g.label, g.sessions.map((s) => s.id)])).toEqual([
      ['Needs you', ['needs']],
      ['Working', ['work']],
      ['Idle', ['idle-new', 'idle-old']]
    ])
  })

  it('leaves out an empty group', () => {
    const view = shareView('connected', { a: card({ id: 'a' }) })
    expect(view.kind === 'list' && view.groups.map((g) => g.key)).toEqual(['working'])
  })

  it.each(['noAnswer', 'refused', 'connecting'] as const)(
    'while %s shows the connection notice and no list',
    (state) => {
      expect(shareView(state, { a: card({ id: 'a' }) })).toEqual({ kind: 'notice' })
    }
  )
})

describe('uploadShared', () => {
  it('adds each file to that terminal`s compose box, uploads it there, and opens the terminal', async () => {
    const calls: [string, string][] = []
    const upload = (f: { name: string }, terminalId: string): Promise<UploadResult> => {
      calls.push([f.name, terminalId])
      return Promise.resolve({ ok: true, path: `/up/${f.name}` })
    }
    const done = uploadShared('t-a', [shared(1), shared(2)], upload)
    expect(useNavStore.getState().route).toEqual({ name: 'terminal', terminalId: 't-a' })
    expect(composeFor('t-a').items.map((i) => i.name)).toEqual(['f1.pdf', 'f2.pdf'])
    await done
    expect(calls).toEqual([
      ['f1.pdf', 't-a'],
      ['f2.pdf', 't-a']
    ])
    expect(composeFor('t-a').items.map((i) => i.path)).toEqual(['/up/f1.pdf', '/up/f2.pdf'])
  })

  it('deletes each cache copy once its upload ends, success or failure', async () => {
    let finishFirst: (r: UploadResult) => void = () => undefined
    const upload = (f: { uri: string }): Promise<UploadResult> =>
      f.uri.includes('1-')
        ? new Promise((r) => (finishFirst = r))
        : Promise.resolve({ ok: false, code: 'internal' })
    const done = uploadShared('t-a', [shared(1), shared(2)], upload)
    await vi.waitFor(() => expect(native.deleted).toEqual([shared(2).uri]))
    finishFirst({ ok: true, path: '/up/f1.pdf' })
    await done
    expect(native.deleted).toEqual([shared(2).uri, shared(1).uri])
  })

  it('a failed too_large upload shows the too-large line in the box', async () => {
    const big = shared(1, { size: 60 * 1024 * 1024 })
    await uploadShared('t-a', [big], () => Promise.resolve({ ok: false, code: 'too_large' }))
    expect(composeFor('t-a').items[0]).toMatchObject({ state: 'failed', code: 'too_large' })
  })
})

describe('cancelShare (the back gesture or ✕)', () => {
  it('drops the shared files, deletes each copy, and returns to the list', () => {
    useNavStore.getState().share([shared(1), shared(2)])
    cancelShare()
    expect(useNavStore.getState().route).toEqual({ name: 'list' })
    expect(native.deleted).toEqual([shared(1).uri, shared(2).uri])
    expect(useComposeStore.getState().boxes).toEqual({})
  })
})

describe('takeShares', () => {
  it('a share routes to the share screen; nothing shared leaves the route alone', async () => {
    await takeShares(native)
    expect(useNavStore.getState().route).toEqual({ name: 'list' })
    native.shared = [shared(1)]
    await takeShares(native)
    expect(useNavStore.getState().route).toEqual({ name: 'share', files: [shared(1)] })
  })

  it('a second share while the screen shows adds its files', async () => {
    native.shared = [shared(1)]
    await takeShares(native)
    native.shared = [shared(2)]
    await takeShares(native)
    expect(useNavStore.getState().route).toEqual({ name: 'share', files: [shared(1), shared(2)] })
  })

  it('never runs two takes at once; a call during a take takes again after it', async () => {
    let calls = 0
    let release: () => void = () => undefined
    const slow = {
      ...native,
      takeSharedFiles: () => {
        calls += 1
        const files = calls === 1 ? [shared(1)] : [shared(2)]
        return calls === 1
          ? new Promise<SharedFile[]>((r) => (release = () => r(files)))
          : Promise.resolve(files)
      }
    }
    const first = takeShares(slow)
    const second = takeShares(slow)
    expect(calls).toBe(1)
    release()
    await Promise.all([first, second])
    expect(calls).toBe(2)
    expect(useNavStore.getState().route).toEqual({ name: 'share', files: [shared(1), shared(2)] })
  })

  it('a take that rejects is logged by code and changes nothing', async () => {
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => undefined)
    await takeShares({ ...native, takeSharedFiles: () => Promise.reject(new Error('boom')) })
    expect(useNavStore.getState().route).toEqual({ name: 'list' })
    expect(warn.mock.calls.map((c) => String(c[0]))).toEqual(['[files] code=share_take_failed'])
  })

  it('no native module takes nothing', async () => {
    await takeShares(null)
    expect(useNavStore.getState().route).toEqual({ name: 'list' })
  })
})

describe('watchShareRoute', () => {
  it('an alert tap that opens a terminal from the share screen releases the copies', () => {
    useNavStore.getState().share([shared(1), shared(2)])
    useNavStore.getState().open('t-other')
    expect(native.deleted).toEqual([shared(1).uri, shared(2).uri])
  })

  it('a second share while the screen shows releases nothing', () => {
    useNavStore.getState().share([shared(1)])
    useNavStore.getState().share([shared(2)])
    expect(native.deleted).toEqual([])
  })

  it('Upload to leaves the copies to their uploads (released when each ends, once)', async () => {
    let finish: (r: UploadResult) => void = () => undefined
    useNavStore.getState().share([shared(1)])
    const done = uploadShared('t-a', [shared(1)], () => new Promise((r) => (finish = r)))
    expect(useNavStore.getState().route).toEqual({ name: 'terminal', terminalId: 't-a' })
    expect(native.deleted).toEqual([])
    finish({ ok: true, path: '/up/f1.pdf' })
    await done
    expect(native.deleted).toEqual([shared(1).uri])
  })
})
