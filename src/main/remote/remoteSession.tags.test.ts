// Invariants I11 and I15 (main part) of phone tags (spec 2026-12-10 "Invariants"): each socket
// gets `tags` after `state.snapshot` and `files.offers`, one `tags` per tags-store change, none
// after close; with 501 tags a valid frame of 500 and `code=tags_frame_capped`. A canary tag name
// is driven through every main path that logs (the cap, a failed send, a throwing tags listener)
// and never reaches a log line. LOCKED (`docs/agent/invariants.lock`): a builder never edits this
// file; changing an invariant is the owner's act.
import { describe, expect, it } from 'vitest'
import { makeFakeContext } from '../api/testSupport'
import { createTagsStore } from '../persistence/tags'
import { MainFrameSchema, PROTOCOL_VERSION, type MainFrame } from '../../shared/remote/protocol'
import type { FileOffer } from '../../shared/remote/files'
import type { Tag } from '../../shared/schemas/tag'
import { createRemoteSessions, type RemoteSessionDeps } from './remoteSession'
import { makeFakeHub, makeFakeSocket, makeFakeTerminals, type FakeSocket } from './test/testRemote'

const CANARY = 'CANARY-TAG-NAME'

const tag = (i: number, name = `tag ${i}`): Tag => ({
  id: `t${i}`,
  name,
  color: 'red',
  workspaceId: null
})

/** A tags store fake: the list it is given, and its listeners. */
function fakeTags(initial: Tag[]): {
  tags: NonNullable<RemoteSessionDeps['tags']>
  set: (next: Tag[]) => void
  listeners: () => number
} {
  let current = initial
  const cbs = new Set<() => void>()
  return {
    tags: {
      list: () => current,
      onChange: (cb) => {
        cbs.add(cb)
        return () => void cbs.delete(cb)
      }
    },
    set: (next) => {
      current = next
      cbs.forEach((cb) => cb())
    },
    listeners: () => cbs.size
  }
}

const offers: NonNullable<RemoteSessionDeps['offers']> = {
  list: (): FileOffer[] => [],
  onChange: () => () => undefined
}

function connect(
  tags: NonNullable<RemoteSessionDeps['tags']>,
  log: (m: string) => void
): FakeSocket {
  const attach = createRemoteSessions({
    hub: makeFakeHub(),
    terminals: makeFakeTerminals(),
    commands: [],
    context: makeFakeContext().ctx,
    appVersion: 'test',
    offers,
    tags,
    log
  })
  const socket = makeFakeSocket()
  attach(socket, { id: 'dev', name: 'Pixel' })
  socket.deliver(
    JSON.stringify({ type: 'hello', protocolVersion: PROTOCOL_VERSION, appVersion: 'x' })
  )
  return socket
}

type TagsFrame = Extract<MainFrame, { type: 'tags' }>

const tagsFrames = (socket: FakeSocket): TagsFrame[] =>
  socket.frames().filter((f): f is TagsFrame => f.type === 'tags')

describe('the tags frame (I11)', () => {
  it('follows welcome, state.snapshot and files.offers with the current list', () => {
    const t = fakeTags([tag(1)])
    const socket = connect(t.tags, () => undefined)
    expect(socket.frames().map((f) => f.type)).toEqual([
      'welcome',
      'state.snapshot',
      'files.offers',
      'tags'
    ])
    expect(tagsFrames(socket)[0]?.tags).toEqual([tag(1)])
  })

  it('sends one tags frame per tags-store change', () => {
    const t = fakeTags([])
    const socket = connect(t.tags, () => undefined)
    t.set([tag(1)])
    t.set([tag(1), tag(2)])
    expect(tagsFrames(socket).map((f) => f.tags.length)).toEqual([0, 1, 2])
  })

  it('after close the listener is gone and a change sends nothing', () => {
    const t = fakeTags([])
    const socket = connect(t.tags, () => undefined)
    expect(t.listeners()).toBe(1)
    socket.emitClose()
    expect(t.listeners()).toBe(0)
    const before = socket.sent.length
    t.set([tag(1)])
    expect(socket.sent.length).toBe(before)
  })

  it('501 tags send a valid frame of the first 500 in draw order and log the cap', () => {
    const many = [...Array.from({ length: 500 }, (_, i) => tag(i)), tag(500, CANARY)]
    const log: string[] = []
    const socket = connect(fakeTags(many).tags, (m) => log.push(m))
    const frame = tagsFrames(socket)[0]
    expect(frame?.tags).toEqual(many.slice(0, 500))
    expect(MainFrameSchema.safeParse(frame).success).toBe(true)
    expect(log).toContain('[claude-watcher][remote] code=tags_frame_capped count=501')
    expect(log.filter((l) => l.includes(CANARY))).toEqual([])
  })
  it('over the cap, globals come first in catalog order, then the workspace tags; a workspace tag is dropped', () => {
    const own = Array.from(
      { length: 300 },
      (_, i): Tag => ({ ...tag(i), id: `w${i}`, workspaceId: 'w1' })
    )
    const globals = Array.from({ length: 201 }, (_, i) => tag(1000 + i))
    const log: string[] = []
    const socket = connect(fakeTags([...own, ...globals]).tags, (m) => log.push(m))
    const sent = tagsFrames(socket)[0]?.tags ?? []
    expect(sent).toEqual([...globals, ...own.slice(0, 299)])
    expect(sent.some((t) => t.id === 'w299')).toBe(false)
    expect(log).toContain('[claude-watcher][remote] code=tags_frame_capped count=501')
  })
})

describe('no tag name in a log (I15, main)', () => {
  it('a failing socket send while sending tags logs send_failed, without the name', () => {
    const t = fakeTags([])
    const log: string[] = []
    const socket = connect(t.tags, (m) => log.push(m))
    socket.send = () => {
      throw new Error(`socket gone while sending ${CANARY}`)
    }
    t.set([tag(1, CANARY)])
    expect(log).toContain('[claude-watcher][remote] code=send_failed')
    expect(log.filter((l) => l.includes(CANARY))).toEqual([])
  })

  it('a throwing tags-store listener logs store_listener_threw, without the name', () => {
    const log: string[] = []
    const store = createTagsStore({ log: (m) => log.push(m) })
    const socket = connect(store, (m) => log.push(m))
    store.onChange(() => {
      throw new Error(`listener bug on ${CANARY}`)
    })
    store.save({ name: CANARY, color: 'red', workspaceId: null })
    expect(log.some((l) => l.includes('code=store_listener_threw store=tags'))).toBe(true)
    expect(
      tagsFrames(socket)
        .at(-1)
        ?.tags.map((x) => x.name)
    ).toEqual([CANARY])
    expect(log.filter((l) => l.includes(CANARY))).toEqual([])
    expect(log.every((l) => l.includes('code='))).toBe(true)
  })
})
