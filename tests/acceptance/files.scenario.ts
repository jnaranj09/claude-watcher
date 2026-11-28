// Acceptance scenario: files between the phone, the desktop and claude (spec 2026-11-27 file
// transfer). The phone uploads a file into a session and gets a path inside `uploads/`; claude
// offers a file with `send_to_phone`; the phone sees the offer and downloads the same bytes.
//
// Order matters: the remote is turned on and the phone paired BEFORE the launch, because a spawn's
// extras are fixed at launch (no files server otherwise, or the tool answers `no_phone`). The
// `send_to_phone` call is made as claude would make it, with the bearer read from the session's
// own `--mcp-config` file (`mcpServerAuthOf`). Launches a real claude (local only).
import { readFileSync, writeFileSync } from 'node:fs'
import { join, sep } from 'node:path'
import { test, expect } from '../e2e/fixtures'
import type { MainFrame } from '../../src/shared/remote/protocol'
import { FILE_NAME_HEADER, REMOTE_FILES_PATH } from '../../src/shared/remote/files'
import { REMOTE, offerNamed, pairedPhone, terminalIdOfDelta, turnPhoneAccessOn } from './fakePhone'
import { givenLaunchedSession, mcpServerAuthOf } from './given'

test.setTimeout(120000)

const FILES_SERVER = 'claude-watcher-files'

test('the phone uploads into a session, claude offers a file, and the phone downloads it', async ({
  app,
  page,
  appEnv,
  launchSession
}) => {
  const frames: MainFrame[] = []

  const phone = await test.step('Given Phone access is on and a phone is paired', async () => {
    await turnPhoneAccessOn(page)
    await page.keyboard.press('Escape')
    return pairedPhone(page, frames)
  })

  const s = await test.step('And a session the operator launched after that', async () => {
    return givenLaunchedSession(app, page, launchSession)
  })

  const terminalId = await test.step('And the phone sees it, with its terminal', async () => {
    // Launched after the phone's snapshot: the card reaches it as a delta.
    const seen = await phone.waitFor(
      (f) => terminalIdOfDelta(f, s.sessionId) !== '',
      'the launched session'
    )
    return terminalIdOfDelta(seen, s.sessionId)
  })

  expect(terminalId).not.toBe('')

  await test.step('When the phone uploads a photo into that session', async () => {
    const res = await fetch(
      `http://${REMOTE}${REMOTE_FILES_PATH}?terminal=${encodeURIComponent(terminalId)}`,
      {
        method: 'POST',
        headers: {
          Authorization: `Bearer ${phone.token}`,
          [FILE_NAME_HEADER]: encodeURIComponent('beach photo.jpg'),
          'Content-Type': 'application/octet-stream'
        },
        body: Buffer.from('jpeg-bytes')
      }
    )
    expect(res.status).toBe(200)
    const { path } = (await res.json()) as { path: string }
    // Then the answer is a path inside the uploads folder, and the file holds the bytes
    expect(path).toContain(`${sep}uploads${sep}${s.sessionId}${sep}`)
    expect(readFileSync(path, 'utf8')).toBe('jpeg-bytes')
  })

  const offerId = await test.step('When claude offers a file with send_to_phone', async () => {
    writeFileSync(join(appEnv.pickDir, 'report.txt'), 'the report')
    const server = mcpServerAuthOf(s, FILES_SERVER)
    const since = phone.mark()
    const res = await fetch(server.url, {
      method: 'POST',
      headers: { Authorization: server.authorization, 'Content-Type': 'application/json' },
      body: JSON.stringify({
        jsonrpc: '2.0',
        id: 1,
        method: 'tools/call',
        params: { name: 'send_to_phone', arguments: { path: 'report.txt' } }
      })
    })
    expect(res.status).toBe(200)
    const answer = (await res.json()) as {
      result?: { content?: Array<{ text?: string }>; isError?: boolean }
    }
    expect(answer.result?.isError ?? false).toBe(false)
    expect(answer.result?.content?.[0]?.text).toBe('Offered to the phone.')
    // Then the phone gets the offer in a files.offers frame
    const offers = await phone.waitFor(
      (f) => offerNamed(f, 'report.txt') !== undefined,
      'the offer of report.txt',
      since
    )
    const offer = offerNamed(offers, 'report.txt')
    expect(offer).toMatchObject({ terminalId, size: 10, state: 'open' })
    return offer?.id ?? ''
  })

  await test.step('Then the phone downloads the same bytes', async () => {
    const res = await fetch(`http://${REMOTE}${REMOTE_FILES_PATH}/${offerId}`, {
      headers: { Authorization: `Bearer ${phone.token}` }
    })
    expect(res.status).toBe(200)
    expect(await res.text()).toBe('the report')
  })

  phone.close()
})
