// Guard: the reader is tested on the box claude draws for the app's own launches. Every launch
// names the session (`-n`), and claude then draws the name in the box's top border, so every
// tested claude version has a named capture that reads `empty`.
import { describe, it, expect } from 'vitest'
import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import { composeClaudeCommand } from '../pty/claudeBin'
import { createTerminalMirror } from '../pty/terminalMirror'
import { SEND_TESTED_CLAUDE } from './constants'
import { findBox, readInputLine } from './inputLine'
import type { ScreenRead } from './screenRead'

const NAME = 'my-session'

/** The `my-session` empty box of one tested version, replayed at its size. */
async function namedCapture(version: string): Promise<ScreenRead> {
  const file = join(__dirname, '__fixtures__', version, 'named', 'short-empty-54x43.bin')
  const m = createTerminalMirror(54, 43, 500)
  m.write(readFileSync(file, 'utf8'))
  await new Promise<void>((done) => m.flush(done))
  const screen = m.readScreen()
  m.dispose()
  if (screen === null) throw new Error('no screen')
  return screen
}

describe('the reader reads the box the app launches', () => {
  it.each([false, true])('the launch names the session (resume: %s)', (resume) => {
    const command = composeClaudeCommand({
      claudeCommand: 'claude',
      sessionId: 'id',
      displayName: NAME,
      hookSettingsPath: null,
      appendSystemPrompt: null,
      model: null,
      permissionMode: null,
      effort: null,
      initialPrompt: null,
      resume,
      pluginDirs: [],
      mcpConfigPaths: [],
      allowedTools: null
    })
    expect(command).toContain(` -n '${NAME}'`)
  })

  it.each([...SEND_TESTED_CLAUDE])('%s has a named capture that reads empty', async (version) => {
    const screen = await namedCapture(version)
    const [top] = findBox(screen) ?? [-1]
    expect((screen.rows[top] ?? []).map((c) => c.ch).join('')).toContain(` ${NAME} `)
    expect(readInputLine(screen).line).toEqual({ kind: 'empty' })
  })
})
