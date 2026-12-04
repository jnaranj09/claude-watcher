// Guard `remote-mirrors` (spec 2026-11-25 §8): a remote command may name the desktop channels it
// matches (`mirrors`, `CH` keys). Every named key must exist in `CH`, so a renamed or removed
// channel cannot leave a command pointing at nothing. There is deliberately NO rule that every
// desktop channel has a remote command: a new desktop feature does not pay for the phone.
import { describe, expect, it } from 'vitest'
import { CH } from '../../src/shared/ipc/contract'
import { remoteCommands } from '../../src/main/remote/commands'

/** The mirror keys a command list names that `CH` does not have. */
function unknownMirrors(
  commands: ReadonlyArray<{ id: string; mirrors?: readonly string[] }>,
  channels: Readonly<Record<string, string>>
): string[] {
  return commands.flatMap((c) =>
    (c.mirrors ?? []).filter((key) => !(key in channels)).map((key) => `${c.id}: ${key}`)
  )
}

describe('remote mirrors', () => {
  it('every mirrors key of every remote command exists in CH', () => {
    expect(unknownMirrors(remoteCommands, CH)).toEqual([])
  })

  it('the check itself names a key that is not in CH', () => {
    expect(
      unknownMirrors([{ id: 'x.y', mirrors: ['sessionArchive', 'noSuchChannel'] }], CH)
    ).toEqual(['x.y: noSuchChannel'])
  })

  it('a command with no mirrors is fine', () => {
    expect(unknownMirrors([{ id: 'folders.recent' }], CH)).toEqual([])
  })
})
