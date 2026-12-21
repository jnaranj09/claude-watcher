// The grown set across a `/clear` (spec 2026-12-16 "Main": `hub.transcriptGrown`, cleared on
// `session.removed`). claude's `/clear` makes main upsert the card under the NEW id first and only
// then send `session.removed` for the OLD id (`adoptCard`). The set is keyed by id, so the old id's
// removal must leave the new id grown, and a later grow of the new id still reaches the phone as
// `chat.changed { terminalId }`. The real hub and the real transcript tail over real temp files.
import { appendFileSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { launchedSession } from '../../__fixtures__/fakeSessions'
import { PROTOCOL_VERSION } from '../../shared/remote/protocol'
import { makeFakeContext } from '../api/testSupport'
import { createHookChannel } from '../hooks/hookChannel'
import { disposeHub, ID, post, startHub, TERMINAL } from '../hub/test/hubRig'
import { createRemoteSessions } from '../remote/remoteSession'
import { makeFakeSocket, makeFakeTerminals } from '../remote/test/testRemote'

/** claude's new id after the `/clear`. */
const NEW_ID = 'aaaaaaaa-0000-4000-8000-0000000000ff'
const LINE = `${JSON.stringify({ type: 'user', message: { content: 'x' } })}\n`
/** The tail's watch is inotify (fast); its poll floor is 2 s. */
const SETTLE = { timeout: 5000, interval: 10 }

let dir: string | null = null

afterEach(() => {
  disposeHub()
  if (dir !== null) rmSync(dir, { recursive: true, force: true })
  dir = null
})

const hookBody = (sessionId: string, path: string): string =>
  JSON.stringify({
    session_id: sessionId,
    hook_event_name: 'UserPromptSubmit',
    transcript_path: path
  })

describe('/clear keeps the new id grown (real hub, real tail)', () => {
  it("the old id's session.removed leaves the new id grown; a later grow still sends chat.changed", async () => {
    dir = mkdtempSync(join(tmpdir(), 'cw-grow-clear-'))
    const oldPath = join(dir, 'old.jsonl')
    const newPath = join(dir, 'new.jsonl')
    writeFileSync(oldPath, LINE)
    writeFileSync(newPath, LINE)
    // After the rebind the terminal is bound to the new id.
    const hookChannel = createHookChannel()
    const oldToken = hookChannel.mint({ sessionId: ID })
    const newToken = hookChannel.mint({ sessionId: NEW_ID })
    const { hub, port } = await startHub({
      hookChannel,
      isSessionLive: () => true,
      getLaunchService: () => ({
        sessionIdFor: (t: string) => (t === TERMINAL ? NEW_ID : null),
        terminalIdFor: (s: string) => (s === NEW_ID ? TERMINAL : null)
      })
    })
    expect(await post(port, `/h/${oldToken}/`, hookBody(ID, oldPath))).toBe(200)
    await vi.waitFor(() => expect(hub.transcriptGrown(ID)).toBe(true), SETTLE)

    // The /clear order: the card under the new id first (grown), then the old id's removal.
    hub.upsertLaunched(launchedSession(NEW_ID))
    expect(await post(port, `/h/${newToken}/`, hookBody(NEW_ID, newPath))).toBe(200)
    await vi.waitFor(() => expect(hub.transcriptGrown(NEW_ID)).toBe(true), SETTLE)
    hub.removeLaunched(ID, 'archive')

    expect(hub.transcriptGrown(ID)).toBe(false)
    expect(hub.transcriptGrown(NEW_ID)).toBe(true)

    const attach = createRemoteSessions({
      hub,
      terminals: makeFakeTerminals(),
      commands: [],
      context: makeFakeContext().ctx,
      appVersion: 'test',
      log: () => undefined
    })
    const socket = makeFakeSocket()
    attach(socket, { id: 'dev', name: 'Pixel' })
    socket.deliver(
      JSON.stringify({ type: 'hello', protocolVersion: PROTOCOL_VERSION, appVersion: 'x' })
    )
    appendFileSync(newPath, LINE)
    await vi.waitFor(
      () =>
        expect(socket.frames().filter((f) => f.type === 'chat.changed')).toEqual([
          { type: 'chat.changed', terminalId: TERMINAL }
        ]),
      SETTLE
    )
    socket.emitClose()
  })
})
