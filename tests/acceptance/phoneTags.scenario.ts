// Acceptance scenario: tags on the phone (spec 2026-12-10 phone tags and filters). Runs the
// production wiring the unit tests fake: index.ts hands the remote server its tags store (the
// `tags` frame), binds the phone's tag write (`buildTagToggle`), and wires the Past store's change
// signal to the desktop (`wirePastSessionsChanged`) and to each socket (`past.changed`). The phone
// turns a tag on a live card, then off the same session's ended record while the desktop's Past
// page is open. Launches a real claude (local only).
import { writeFileSync } from 'node:fs'
import { test, expect } from '../e2e/fixtures'
import { hookCommon, postHook } from '../e2e/support/hookPost'
import { pairedPhone, turnPhoneAccessOn } from './fakePhone'
import { givenLaunchedSession } from './given'
import type { MainFrame } from '../../src/shared/remote/protocol'
import { TAGS_FILE_VERSION, type Tag } from '../../src/shared/schemas/tag'

test.setTimeout(150000)

const TAG: Tag = { id: 'acceptance-tag', name: 'urgent', color: 'red', workspaceId: null }

// electron-store keeps the file under its key (`electronTagsBlobStore.ts`).
test.use({
  seedFiles: { 'claude-watcher-tags.json': { tags: { version: TAGS_FILE_VERSION, tags: [TAG] } } }
})

const chipOf = (scope: string): string =>
  `${scope} [data-testid="tag-chip"][data-tag-id="${TAG.id}"]`

test('the phone gets the tag list, tags a live card, and untags its ended record on the open Past page', async ({
  app,
  page,
  appEnv,
  launchSession
}) => {
  const s = await test.step('Given a session the operator launched', async () => {
    return givenLaunchedSession(app, page, launchSession)
  })

  const frames: MainFrame[] = []

  const phone = await test.step('And a paired phone', async () => {
    await turnPhoneAccessOn(page)
    await page.keyboard.press('Escape')
    await expect(page.locator('[data-testid="settings-overlay"]')).toHaveCount(0)
    return pairedPhone(page, frames)
  })

  await test.step('Then the phone gets the tag list, after the offer list', async () => {
    const tagsFrame = await phone.waitFor((f) => f.type === 'tags', 'the tags frame')
    expect(tagsFrame).toEqual({ type: 'tags', tags: [TAG] })
    const offersAt = frames.findIndex((f) => f.type === 'files.offers')
    expect(offersAt).toBeGreaterThanOrEqual(0)
    expect(frames.indexOf(tagsFrame)).toBeGreaterThan(offersAt)
  })

  const card = `[data-column] [data-session-id="${s.sessionId}"]`

  await test.step('When the phone turns the tag on the live session', async () => {
    const answer = await phone.rpc('sessions.tag', { id: s.sessionId, tagId: TAG.id, on: true })
    expect(answer).toMatchObject({ type: 'rpc.result', ok: true, output: { tagIds: [TAG.id] } })
  })

  await test.step('Then the desktop card shows the tag', async () => {
    await expect(page.locator(chipOf(card))).toHaveCount(1, { timeout: 10000 })
  })

  await test.step('Given the session ended and was archived, its tag kept', async () => {
    // claude writes its transcript on the first prompt; a session with none gets no record.
    const common = hookCommon(s.sessionId, appEnv.pickDir)
    writeFileSync(common.transcript_path ?? '', '')
    const status = await postHook(s.hookPath, {
      ...common,
      hook_event_name: 'Stop',
      stop_hook_active: false,
      last_assistant_message: 'Done.'
    })
    expect(status).toBe(200)
    await page.locator('[data-testid="focused-archive"]').click()
    await expect(page.locator(card)).toHaveCount(0)
  })

  const row = `[data-testid="past-session-tags-${s.sessionId}"]`

  await test.step('And the desktop Past sessions page is open, showing the tag', async () => {
    await page.getByTestId('app-menu').click()
    await page.getByTestId('app-menu-sessions').click()
    await page.getByTestId('sessions-menu-past').click()
    await expect(page.locator(chipOf(row))).toHaveCount(1, { timeout: 10000 })
  })

  const since = phone.mark()

  await test.step('When the phone turns the tag off the ended record', async () => {
    const answer = await phone.rpc('past.tag', { id: s.sessionId, tagId: TAG.id, on: false })
    expect(answer).toMatchObject({ type: 'rpc.result', ok: true, output: { tagIds: [] } })
  })

  await test.step('Then the phone is told the Past list changed', async () => {
    await phone.waitFor((f) => f.type === 'past.changed', 'the past.changed frame', since)
  })

  await test.step('And the open desktop Past page re-lists without the tag', async () => {
    await expect(page.locator(chipOf(row))).toHaveCount(0, { timeout: 10000 })
    await expect(page.getByTestId('past-session-row')).toHaveCount(1)
  })

  phone.close()
})
