// Tests for the absolute-`claude` resolver (claudeBin.ts).
//
// The headline case is the CachyOS/Arch + KDE regression this module exists for: the app is
// launched from the KDE menu, so it inherits the graphical-session PATH (no `~/.local/bin`),
// and `bash -l -c` returns out of Arch's stock `~/.bashrc` at its non-interactive guard —
// BEFORE the line that would add `~/.local/bin`. Pre-fix that spawned bare `claude`, bash
// exited 127, and the board showed "Terminal exited." The `wellKnown` fallback is the guard
// that fixes it; `resolves the REAL KDE-session repro` below is its fault-injection proof —
// drop the wellKnown block from resolveClaudeBin and that test goes red.

import { describe, it, expect, beforeAll } from 'vitest'
import {
  resolveClaudeBin,
  shellQuote,
  prependToPath,
  composeClaudeCommand,
  QUESTION_FORMAT_PROMPT
} from './claudeBin'
import { NEEDS_YOU_MARKER } from '../hooks/needsYouMarker'
import type { ClaudeCommandSpec } from './claudeBin'
import { EFFORT_LEVELS } from '../../shared/schemas/template'
import { buildWorkerPrompt, joinSystemPrompt } from '../goals/goalPrompt'
import { execFileSync } from 'node:child_process'
import { mkdtempSync, writeFileSync, chmodSync, existsSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'

/** The exact PATH a KDE-menu-launched app inherits on this machine (read from
 *  plasmashell's /proc/<pid>/environ). Note: no `~/.local/bin`. */
const KDE_SESSION_PATH =
  '/usr/local/bin:/usr/bin:/bin:/usr/local/sbin:/opt/cuda/bin:/usr/bin/site_perl:/usr/bin/vendor_perl:/usr/bin/core_perl'

const HOME = '/home/dev'

/** An `isExecutable` fake over an explicit set of existing executables. */
const only =
  (...paths: string[]) =>
  (p: string): boolean =>
    paths.includes(p)

describe('resolveClaudeBin', () => {
  it('resolves the REAL KDE-session repro: stripped PATH + claude in ~/.local/bin', () => {
    // This is the bug. The PATH scan MUST miss and the well-known fallback MUST land.
    const r = resolveClaudeBin({
      isExecutable: only(`${HOME}/.local/bin/claude`),
      path: KDE_SESSION_PATH,
      home: HOME
    })

    expect(r.command).toBe(`${HOME}/.local/bin/claude`)
    expect(r.dir).toBe(`${HOME}/.local/bin`)
    expect(r.source).toBe('wellKnown')
    // The whole point: never the bare command that exits 127.
    expect(r.command).not.toBe('claude')
  })

  it('prefers a PATH hit over the well-known list (an interactive-PATH dev run)', () => {
    const r = resolveClaudeBin({
      isExecutable: only('/usr/bin/claude', `${HOME}/.local/bin/claude`),
      path: `/usr/bin:${HOME}/.local/bin`,
      home: HOME
    })

    expect(r.command).toBe('/usr/bin/claude')
    expect(r.source).toBe('path')
  })

  it('the operator override wins over both PATH and well-known', () => {
    const r = resolveClaudeBin({
      isExecutable: only('/opt/custom/claude', '/usr/bin/claude', `${HOME}/.local/bin/claude`),
      path: '/usr/bin',
      home: HOME,
      override: '/opt/custom/claude'
    })

    expect(r.command).toBe('/opt/custom/claude')
    expect(r.dir).toBe('/opt/custom')
    expect(r.source).toBe('override')
  })

  it('a set-but-unusable override FALLS THROUGH instead of hard-failing the launch', () => {
    const r = resolveClaudeBin({
      isExecutable: only(`${HOME}/.local/bin/claude`),
      path: KDE_SESSION_PATH,
      home: HOME,
      override: '/opt/typo/claude' // not executable
    })

    expect(r.command).toBe(`${HOME}/.local/bin/claude`)
    expect(r.source).toBe('wellKnown')
  })

  it('an empty-string override is treated as unset', () => {
    const r = resolveClaudeBin({
      isExecutable: only('/usr/bin/claude'),
      path: '/usr/bin',
      home: HOME,
      override: ''
    })

    expect(r.source).toBe('path')
  })

  it('falls back to the older ~/.claude/local layout when ~/.local/bin has no claude', () => {
    const r = resolveClaudeBin({
      isExecutable: only(`${HOME}/.claude/local/claude`),
      path: KDE_SESSION_PATH,
      home: HOME
    })

    expect(r.command).toBe(`${HOME}/.claude/local/claude`)
    expect(r.source).toBe('wellKnown')
  })

  it('unresolved keeps the pre-fix bare command (never invents a path, never throws)', () => {
    const r = resolveClaudeBin({
      isExecutable: () => false,
      path: KDE_SESSION_PATH,
      home: HOME
    })

    expect(r.command).toBe('claude')
    expect(r.dir).toBeNull()
    expect(r.source).toBe('unresolved')
  })

  it('an undefined/empty PATH does not throw and still reaches the well-known list', () => {
    const r = resolveClaudeBin({
      isExecutable: only(`${HOME}/.local/bin/claude`),
      path: undefined,
      home: HOME
    })

    expect(r.source).toBe('wellKnown')
  })

  it('skips empty PATH segments (POSIX "cwd") — never launches a cwd-relative claude', () => {
    const isExecutable = (p: string): boolean => p === 'claude' || p === '/claude'
    const r = resolveClaudeBin({ isExecutable, path: '::', home: HOME })

    expect(r.source).toBe('unresolved')
    expect(r.command).toBe('claude')
  })

  it('handles a trailing-slash PATH segment without doubling the separator', () => {
    const r = resolveClaudeBin({
      isExecutable: only('/usr/bin/claude'),
      path: '/usr/bin/',
      home: HOME
    })

    expect(r.command).toBe('/usr/bin/claude')
  })
})

describe('shellQuote', () => {
  it('quotes a plain path', () => {
    expect(shellQuote('/home/dev/.local/bin/claude')).toBe("'/home/dev/.local/bin/claude'")
  })

  it('survives a home dir containing a space (the command must not split)', () => {
    expect(shellQuote('/home/dev user/.local/bin/claude')).toBe(
      "'/home/dev user/.local/bin/claude'"
    )
  })

  it('escapes an embedded single quote so the quoting cannot be broken out of', () => {
    // POSIX form: close, escaped-quote, reopen.
    expect(shellQuote("/home/o'brien/claude")).toBe(`'/home/o'\\''brien/claude'`)
  })
})

describe('prependToPath', () => {
  it('prepends the resolved dir so claude subprocesses see its siblings', () => {
    expect(prependToPath(`${HOME}/.local/bin`, KDE_SESSION_PATH)).toBe(
      `${HOME}/.local/bin:${KDE_SESSION_PATH}`
    )
  })

  it('does NOT duplicate a dir already on PATH', () => {
    expect(prependToPath('/usr/bin', '/usr/bin:/bin')).toBe('/usr/bin:/bin')
  })

  it('leaves PATH untouched when the binary was unresolved', () => {
    expect(prependToPath(null, KDE_SESSION_PATH)).toBe(KDE_SESSION_PATH)
  })

  it('handles an absent PATH', () => {
    expect(prependToPath('/usr/bin', undefined)).toBe('/usr/bin')
    expect(prependToPath('/usr/bin', '')).toBe('/usr/bin')
    expect(prependToPath(null, undefined)).toBeUndefined()
  })
})

// Name-sync — the composed launch command. This lives in claudeBin.ts precisely so it CAN be
// tested: `rawClaudeSpawn` sits in index.ts, which nothing can import, so an inlined
// composition would be unfalsifiable. [spec-claude-session-name-sync.md]
describe('composeClaudeCommand', () => {
  const BIN = '/home/dev/.local/bin/claude'
  const SID = 'aaaaaaaa-0000-4000-8000-000000000001'

  function spec(overrides: Partial<ClaudeCommandSpec> = {}): ClaudeCommandSpec {
    return {
      claudeCommand: BIN,
      sessionId: SID,
      displayName: 'x',
      hookSettingsPath: null,
      appendSystemPrompt: null,
      model: null,
      permissionMode: null,
      effort: null,
      initialPrompt: null,
      resume: false,
      pluginDirs: [],
      mcpConfigPaths: [],
      allowedTools: null,
      ...overrides
    }
  }

  describe('composeClaudeCommand — template flags (--model / --permission-mode)', () => {
    it('both null ⇒ the pre-template command, byte for byte', () => {
      expect(composeClaudeCommand(spec({ displayName: 'billing api' }))).toBe(
        `'${BIN}' --session-id '${SID}' -n 'billing api'`
      )
    })
    it('appends --model and --permission-mode after every other flag, shell-quoted', () => {
      expect(composeClaudeCommand(spec({ model: 'opus', permissionMode: 'acceptEdits' }))).toBe(
        `'${BIN}' --session-id '${SID}' -n 'x' --model 'opus' --permission-mode 'acceptEdits'`
      )
    })
    it('a full model name with brackets is one quoted argument', () => {
      expect(composeClaudeCommand(spec({ model: 'claude-fable-5[1m]' }))).toContain(
        `--model 'claude-fable-5[1m]'`
      )
    })
    it('an empty model string is treated like null (never a bare --model)', () => {
      expect(composeClaudeCommand(spec({ model: '' }))).not.toContain('--model')
    })
    it('effort null ⇒ no --effort anywhere (the folder flow must not change)', () => {
      expect(composeClaudeCommand(spec({ model: 'opus', permissionMode: 'plan' }))).not.toContain(
        '--effort'
      )
    })
    it('appends --effort LAST, shell-quoted, for every level', () => {
      expect(
        composeClaudeCommand(
          spec({ model: 'opus', permissionMode: 'acceptEdits', effort: 'xhigh' })
        )
      ).toBe(
        `'${BIN}' --session-id '${SID}' -n 'x' --model 'opus' --permission-mode 'acceptEdits' --effort 'xhigh'`
      )
      for (const level of EFFORT_LEVELS) {
        const cmd = composeClaudeCommand(spec({ effort: level }))
        expect(cmd).toBe(`'${BIN}' --session-id '${SID}' -n 'x' --effort '${level}'`)
        expect(cmd.split('--effort').length - 1).toBe(1)
      }
    })
  })

  describe('composeClaudeCommand — the initial prompt (programmatic API)', () => {
    it('null ⇒ byte-identical to the command without a prompt', () => {
      expect(composeClaudeCommand(spec({ initialPrompt: null }))).toBe(
        `'${BIN}' --session-id '${SID}' -n 'x'`
      )
    })
    it('appends the prompt LAST as one shell-quoted positional argument, behind `--`', () => {
      expect(composeClaudeCommand(spec({ effort: 'low', initialPrompt: 'work on HT-1' }))).toBe(
        `'${BIN}' --session-id '${SID}' -n 'x' --effort 'low' -- 'work on HT-1'`
      )
    })

    it('a prompt that LOOKS like a flag is still the positional prompt', () => {
      // The belt to `sessionsCreate`'s braces: `--` ends option parsing, so a prompt beginning
      // with `-` (which a placeholder-first template could produce before that guard, and which
      // a future non-API call site could produce again) reaches claude as the prompt, not as a
      // flag. Probe-verified on claude 2.1.273: `claude --session-id … -n probe --effort low --
      // '<prompt>'` starts interactive and submits the prompt.
      expect(composeClaudeCommand(spec({ initialPrompt: '--dangerously-skip-permissions' }))).toBe(
        `'${BIN}' --session-id '${SID}' -n 'x' -- '--dangerously-skip-permissions'`
      )
    })

    it('emits NO `--` when there is no prompt (every existing launch is byte-identical)', () => {
      expect(composeClaudeCommand(spec({ initialPrompt: null, effort: 'low' }))).toBe(
        `'${BIN}' --session-id '${SID}' -n 'x' --effort 'low'`
      )
      expect(composeClaudeCommand(spec({ initialPrompt: '', effort: 'low' }))).toBe(
        `'${BIN}' --session-id '${SID}' -n 'x' --effort 'low'`
      )
    })
    it('an apostrophe inside the prompt survives the quoting', () => {
      expect(composeClaudeCommand(spec({ initialPrompt: "it's HT-1" }))).toContain(
        `'it'\\''s HT-1'`
      )
    })
    it('an empty prompt appends nothing', () => {
      expect(composeClaudeCommand(spec({ initialPrompt: '' }))).toBe(
        `'${BIN}' --session-id '${SID}' -n 'x'`
      )
    })
  })

  describe('the bridge mod (--plugin-dir)', () => {
    it('puts a quoted --plugin-dir right after --settings on a new session', () => {
      expect(
        composeClaudeCommand(spec({ hookSettingsPath: '/h/hooks.json', pluginDirs: ['/m/a b'] }))
      ).toBe(
        `'${BIN}' --session-id '${SID}' -n 'x' --settings '/h/hooks.json' --plugin-dir '/m/a b'`
      )
    })

    it('puts a quoted --plugin-dir right after --settings on the --resume form', () => {
      expect(
        composeClaudeCommand(
          spec({ resume: true, hookSettingsPath: '/h/hooks.json', pluginDirs: ['/m/a b'] })
        )
      ).toBe(`'${BIN}' --resume '${SID}' -n 'x' --settings '/h/hooks.json' --plugin-dir '/m/a b'`)
    })

    it('composes byte-identically to before when pluginDirs is empty', () => {
      expect(composeClaudeCommand(spec({ hookSettingsPath: '/h/hooks.json' }))).toBe(
        `'${BIN}' --session-id '${SID}' -n 'x' --settings '/h/hooks.json'`
      )
    })

    it('an empty folder in pluginDirs gets no --plugin-dir flag', () => {
      expect(
        composeClaudeCommand(spec({ hookSettingsPath: '/s.json', pluginDirs: ['', '/m/b', ''] }))
      ).toBe(`'${BIN}' --session-id '${SID}' -n 'x' --settings '/s.json' --plugin-dir '/m/b'`)
    })

    it('composes one --plugin-dir flag per folder, in order, on both forms', () => {
      const two = {
        hookSettingsPath: '/s.json',
        pluginDirs: ['/m/watcher-bridge', '/m/watcher-memory'],
        appendSystemPrompt: 'nudge'
      }
      expect(composeClaudeCommand(spec(two))).toBe(
        `'${BIN}' --session-id '${SID}' -n 'x' --settings '/s.json' --plugin-dir '/m/watcher-bridge' --plugin-dir '/m/watcher-memory' --append-system-prompt 'nudge'`
      )
      expect(composeClaudeCommand(spec({ ...two, resume: true }))).toBe(
        `'${BIN}' --resume '${SID}' -n 'x' --settings '/s.json' --plugin-dir '/m/watcher-bridge' --plugin-dir '/m/watcher-memory' --append-system-prompt 'nudge'`
      )
    })
  })

  it('carries the minted session id AND the operator name as claude -n', () => {
    expect(composeClaudeCommand(spec({ displayName: 'billing api' }))).toBe(
      `'${BIN}' --session-id '${SID}' -n 'billing api'`
    )
  })

  it('QUOTES a name containing an apostrophe — the injection this guard exists for', () => {
    // SessionNameSchema bans control characters but ALLOWS an apostrophe. Un-quoted, `it's`
    // would close the shell quoting and split the command into pieces the shell then runs.
    const cmd = composeClaudeCommand(spec({ displayName: "it's mine" }))

    expect(cmd).toBe(`'${BIN}' --session-id '${SID}' -n 'it'\\''s mine'`)
  })

  // Run the composed string through a REAL `$SHELL -l -c`, exactly as rawClaudeSpawn does,
  // with a stub standing in for claude that reports the argv it actually received. Asserting
  // the composed STRING proves what we wrote; this proves what the shell then does with it —
  // which is the thing that actually matters for an injection guard.
  describe('under a real shell', () => {
    let stub = ''
    beforeAll(() => {
      stub = join(mkdtempSync(join(tmpdir(), 'c9-argv-')), 'claude-stub.sh')
      // Print one argument per line so argument BOUNDARIES are visible (echo would hide them).
      writeFileSync(stub, '#!/bin/sh\nfor a in "$@"; do printf "%s\\n" "$a"; done\n')
      chmodSync(stub, 0o755)
    })

    const argvFor = (name: string, settingsPath: string | null = null): string[] =>
      execFileSync(
        '/bin/sh',
        [
          '-l',
          '-c',
          composeClaudeCommand(
            spec({ claudeCommand: stub, displayName: name, hookSettingsPath: settingsPath })
          )
        ],
        {
          encoding: 'utf8'
        }
      )
        .split('\n')
        .filter((l) => l !== '')

    it('passes an apostrophe name as ONE argument, running nothing extra', () => {
      expect(argvFor("it's mine")).toEqual(['--session-id', SID, '-n', "it's mine"])
    })

    it('does not let a name run a second command', () => {
      // Un-quoted, the `;` would end the claude command and the shell would run the rest.
      expect(argvFor("x'; echo PWNED; '")).toEqual(['--session-id', SID, '-n', "x'; echo PWNED; '"])
    })

    it('does not let a name substitute a command', () => {
      expect(argvFor('$(echo PWNED) `echo PWNED2`')).toEqual([
        '--session-id',
        SID,
        '-n',
        '$(echo PWNED) `echo PWNED2`'
      ])
    })

    it('delivers a spaced --settings path as ONE argument, name still intact', () => {
      // Both operator-influenced values quoted at once: proves the two quoted arguments do not
      // interfere with each other once a real shell splits the command.
      expect(argvFor("it's mine", '/tmp/a b/hooks.json')).toEqual([
        '--session-id',
        SID,
        '-n',
        "it's mine",
        '--settings',
        '/tmp/a b/hooks.json'
      ])
    })

    it('QUESTION_FORMAT_PROMPT asks for the backtick-wrapped Needs you: token', () => {
      expect(QUESTION_FORMAT_PROMPT).toContain(`\`${NEEDS_YOU_MARKER}\``)
    })

    it('delivers QUESTION_FORMAT_PROMPT to claude as ONE argument with the exact text', () => {
      // The question-format nudge (DA-4) is shell-quoted, not app-quoted — this proves a REAL
      // shell hands it to claude intact as a single argv entry, not split on its spaces/quotes.
      const cmd = composeClaudeCommand(
        spec({ claudeCommand: stub, appendSystemPrompt: QUESTION_FORMAT_PROMPT })
      )
      const argv = execFileSync('/bin/sh', ['-l', '-c', cmd], { encoding: 'utf8' })
        .split('\n')
        .filter((l) => l !== '')

      expect(argv).toEqual([
        '--session-id',
        SID,
        '-n',
        'x',
        '--append-system-prompt',
        QUESTION_FORMAT_PROMPT
      ])
    })

    it('hands a hostile initial prompt to claude as ONE positional argument', () => {
      // The programmatic API's prompt is REQUEST-supplied text reaching a shell — the same
      // injection surface as the operator-typed name, which is why it is shell-quoted. Proving
      // the composed string is not enough here; this proves what a real shell does with it.
      const prompt = "fix HT-1; echo PWNED $(echo PWNED2) `echo PWNED3` — it's urgent"
      const cmd = composeClaudeCommand(spec({ claudeCommand: stub, initialPrompt: prompt }))
      const argv = execFileSync('/bin/sh', ['-l', '-c', cmd], { encoding: 'utf8' })
        .split('\n')
        .filter((l) => l !== '')

      expect(argv).toEqual(['--session-id', SID, '-n', 'x', '--', prompt])
    })

    it('delivers a flag-shaped prompt behind `--`, as one argument', () => {
      // What a real shell does with the `--` separator: it is its own argv entry and the prompt
      // follows it intact, so claude's own parser stops reading options at that point.
      const prompt = '--dangerously-skip-permissions'
      const cmd = composeClaudeCommand(spec({ claudeCommand: stub, initialPrompt: prompt }))
      const argv = execFileSync('/bin/sh', ['-l', '-c', cmd], { encoding: 'utf8' })
        .split('\n')
        .filter((l) => l !== '')

      expect(argv).toEqual(['--session-id', SID, '-n', 'x', '--', prompt])
    })

    it('hands claude each --plugin-dir, spaced or holding an apostrophe, as ONE argument, right after --settings', () => {
      const cmd = composeClaudeCommand(
        spec({
          claudeCommand: stub,
          hookSettingsPath: '/h/hooks.json',
          pluginDirs: ["/m/it's mod", "/m/a b/it's memory"]
        })
      )
      const argv = execFileSync('/bin/sh', ['-l', '-c', cmd], { encoding: 'utf8' })
        .split('\n')
        .filter((l) => l !== '')

      expect(argv).toEqual([
        '--session-id',
        SID,
        '-n',
        'x',
        '--settings',
        '/h/hooks.json',
        '--plugin-dir',
        "/m/it's mod",
        '--plugin-dir',
        "/m/a b/it's memory"
      ])
    })

    describe('the --resume form (past sessions, D-1)', () => {
      it('composes `claude --resume <id> -n <name>` with NO --session-id, NO template flags and NO prompt', () => {
        const cmd = composeClaudeCommand(
          spec({
            resume: true,
            displayName: 'renamed',
            hookSettingsPath: '/h/hooks.json',
            appendSystemPrompt: 'nudge',
            model: 'opus',
            permissionMode: 'acceptEdits',
            effort: 'high',
            initialPrompt: 'never on resume'
          })
        )
        expect(cmd).toBe(
          `'${BIN}' --resume '${SID}' -n 'renamed' --settings '/h/hooks.json' --append-system-prompt 'nudge'`
        )
        expect(cmd).not.toContain('--session-id')
        expect(cmd).not.toContain('--model')
        expect(cmd).not.toContain(' -- ')
      })

      // R3: a rename made just before an archive never reached claude (it rides the NEXT prompt),
      // so a resume without `-n` came back under claude's OLD name and the card reverted to it.
      // Probe 2026-09-28, claude 2.1.284: `--resume <id> -n <name>` is accepted, keeps the id and
      // applies the name (sessions/<pid>.json, the transcript's custom-title, the terminal title).
      it('under a real shell hands claude exactly [--resume, <id>, -n, <name>, --settings, <path>]', () => {
        const dir = mkdtempSync(join(tmpdir(), 'c9-name-'))
        const marker = join(dir, 'pwned')
        try {
          const hostile = `it's mine'; touch '${marker}'; $(touch '${marker}')`
          const cmd = composeClaudeCommand(
            spec({
              resume: true,
              claudeCommand: stub,
              displayName: hostile,
              hookSettingsPath: '/tmp/a b/hooks.json'
            })
          )
          const argv = execFileSync('/bin/sh', ['-l', '-c', cmd], { encoding: 'utf8' })
            .split('\n')
            .filter((l) => l !== '')
          expect(argv).toEqual([
            '--resume',
            SID,
            '-n',
            hostile,
            '--settings',
            '/tmp/a b/hooks.json'
          ])
          expect(existsSync(marker)).toBe(false)
        } finally {
          rmSync(dir, { recursive: true, force: true })
        }
      })

      // SEC-1: a forged hook session_id can be adopted onto a card, archived, and reopened with
      // --resume. The id reached the shell inside hand-written '…', so a `'` in it closed the
      // quoting and the rest ran as a command. Revert either shellQuote and these go red.
      it.each([true, false])('does not let a hostile id run a command (resume: %s)', (resume) => {
        const dir = mkdtempSync(join(tmpdir(), 'c9-sid-'))
        const marker = join(dir, 'pwned')
        try {
          const hostile = `x'; touch '${marker}'; '`
          const cmd = composeClaudeCommand(
            spec({ resume, claudeCommand: stub, sessionId: hostile, displayName: '' })
          )
          const argv = execFileSync('/bin/sh', ['-l', '-c', cmd], { encoding: 'utf8' })
            .split('\n')
            .filter((l) => l !== '')
          expect(argv).toEqual([resume ? '--resume' : '--session-id', hostile])
          expect(existsSync(marker)).toBe(false)
        } finally {
          rmSync(dir, { recursive: true, force: true })
        }
      })

      it('resume: false composes byte-identically to before (no regression)', () => {
        expect(composeClaudeCommand(spec({ displayName: 'billing api' }))).toBe(
          `'${BIN}' --session-id '${SID}' -n 'billing api'`
        )
      })
    })

    // A session started from goal tasks (spec 2026-10-19 goals). Its prompt block holds task
    // titles, and the block has newlines, so the stub here ends each argument with a NUL instead
    // of a newline: a multi-line argument must come back as ONE argument.
    describe('a session started from tasks', () => {
      let nulStub = ''
      beforeAll(() => {
        nulStub = join(mkdtempSync(join(tmpdir(), 'c9-argv0-')), 'claude-stub.sh')
        writeFileSync(nulStub, '#!/bin/sh\nfor a in "$@"; do printf "%s\\0" "$a"; done\n')
        chmodSync(nulStub, 0o755)
      })
      const argv0 = (over: Partial<ClaudeCommandSpec>): string[] =>
        execFileSync(
          '/bin/sh',
          ['-l', '-c', composeClaudeCommand(spec({ ...over, claudeCommand: nulStub }))],
          { encoding: 'utf8' }
        )
          .split('\0')
          .slice(0, -1)

      it.each([true, false])(
        '--mcp-config and --allowedTools reach argv unchanged (resume: %s)',
        (resume) => {
          const argv = argv0({
            resume,
            appendSystemPrompt: 'block',
            mcpConfigPaths: ["/data/mcp/it's 1.json"],
            allowedTools: 'mcp__claude-watcher__mark_task_done'
          })
          expect(argv).toEqual([
            resume ? '--resume' : '--session-id',
            SID,
            '-n',
            'x',
            '--append-system-prompt',
            'block',
            '--mcp-config',
            "/data/mcp/it's 1.json",
            '--allowedTools',
            'mcp__claude-watcher__mark_task_done'
          ])
        }
      )

      it.each([true, false])(
        'two config paths follow one --mcp-config, and the next flag still starts with -- (resume: %s)',
        (resume) => {
          const cmd = composeClaudeCommand(
            spec({ resume, mcpConfigPaths: ['a.json', 'b.json'], allowedTools: 'x,y' })
          )
          expect(cmd).toContain(` --mcp-config 'a.json' 'b.json' --allowedTools 'x,y'`)
          const argv = argv0({
            resume,
            mcpConfigPaths: ['/data/mcp/a.json', "/data/mcp/it's b.json"],
            allowedTools: 'x,y'
          })
          expect(argv).toEqual([
            resume ? '--resume' : '--session-id',
            SID,
            '-n',
            'x',
            '--mcp-config',
            '/data/mcp/a.json',
            "/data/mcp/it's b.json",
            '--allowedTools',
            'x,y'
          ])
        }
      )

      it('a prompt block with quotes, $(...) and a 200-char title reaches argv unchanged', () => {
        const dir = mkdtempSync(join(tmpdir(), 'c9-block-'))
        const marker = join(dir, 'pwned')
        try {
          const long = `${'a'.repeat(191)} it's 200`
          expect(long).toHaveLength(200)
          const block = joinSystemPrompt(
            QUESTION_FORMAT_PROMPT,
            buildWorkerPrompt({
              goalName: `Ship "v2" $(touch '${marker}')`,
              tasks: [
                { id: 't-1', title: `Fix it's \`touch ${marker}\` and "quotes"` },
                { id: 't-2', title: long }
              ],
              hasGoalTools: true
            })
          )
          expect(block).not.toBeNull()
          const argv = argv0({ appendSystemPrompt: block })
          expect(argv).toEqual(['--session-id', SID, '-n', 'x', '--append-system-prompt', block])
          expect(existsSync(marker)).toBe(false)
        } finally {
          rmSync(dir, { recursive: true, force: true })
        }
      })

      it.each([true, false])(
        'an empty config list and null tools emit no flag (resume: %s)',
        (resume) => {
          const cmd = composeClaudeCommand(
            spec({ resume, appendSystemPrompt: 'block', mcpConfigPaths: [], allowedTools: null })
          )
          expect(cmd).not.toContain('--mcp-config')
          expect(cmd).not.toContain('--allowedTools')
          expect(cmd).toBe(
            `'${BIN}' ${resume ? '--resume' : '--session-id'} '${SID}' -n 'x' --append-system-prompt 'block'`
          )
        }
      )
    })
  })

  it('quotes a name with spaces, semicolons and substitutions as a single argument', () => {
    const cmd = composeClaudeCommand(spec({ displayName: 'a b; rm -rf /tmp/x $(whoami) `id`' }))

    expect(cmd).toContain(`-n 'a b; rm -rf /tmp/x $(whoami) \`id\`'`)
  })

  it('omits -n entirely for an empty name — never emit a bare flag that eats the next arg', () => {
    expect(composeClaudeCommand(spec({ displayName: '' }))).toBe(`'${BIN}' --session-id '${SID}'`)
  })

  it('still quotes a claude path containing a space', () => {
    expect(composeClaudeCommand(spec({ claudeCommand: '/home/dev user/bin/claude' }))).toContain(
      `'/home/dev user/bin/claude'`
    )
  })

  // ZERO-FOOTPRINT hook delivery. The flag is how the hook block reaches claude now that
  // nothing is written into the operator's project, so a session launched WITHOUT it reports
  // no status at all — losing this arg silently breaks the whole board.
  describe('--settings (zero-footprint hook delivery)', () => {
    const SETTINGS = '/home/dev/.config/c9watch/claude-hooks.settings.json'

    it('appends --settings with the hook file path', () => {
      expect(
        composeClaudeCommand(spec({ displayName: 'billing api', hookSettingsPath: SETTINGS }))
      ).toBe(`'${BIN}' --session-id '${SID}' -n 'billing api' --settings '${SETTINGS}'`)
    })

    it('omits the flag on null — the fail-soft path when the file could not be written', () => {
      // A bare `--settings` would swallow the next argument, and there is no next argument
      // here, so claude would take the flag with a missing value. Omit it entirely instead.
      const cmd = composeClaudeCommand(spec())

      expect(cmd).not.toContain('--settings')
    })

    it('omits the flag on an empty path too', () => {
      expect(composeClaudeCommand(spec({ hookSettingsPath: '' }))).not.toContain('--settings')
    })

    it('QUOTES a settings path containing a space', () => {
      // Electron's userData dir sits under the operator's home; a space there would split the
      // path into two arguments and claude would read a file that does not exist.
      const cmd = composeClaudeCommand(
        spec({ hookSettingsPath: '/home/dev user/.config/c9/hooks.json' })
      )

      expect(cmd).toContain(`--settings '/home/dev user/.config/c9/hooks.json'`)
    })
  })

  // Deterministic-attention (DA-4) — the question-format nudge given to every app-launched
  // claude via --append-system-prompt (probe-verified GO on claude ≥2.1.245).
  describe('--append-system-prompt (question-format nudge)', () => {
    it('appends --append-system-prompt shell-quoted when a prompt is given', () => {
      const cmd = composeClaudeCommand(
        spec({ appendSystemPrompt: "ask with AskUserQuestion; end questions with '?'" })
      )

      expect(cmd).toContain(
        ` --append-system-prompt ${shellQuote("ask with AskUserQuestion; end questions with '?'")}`
      )
    })

    it('omits the flag entirely for null (fail-soft — the spawn works without the nudge)', () => {
      const cmd = composeClaudeCommand(spec({ displayName: 'n' }))

      expect(cmd).not.toContain('--append-system-prompt')
    })

    it('omits the flag for an empty prompt too', () => {
      expect(composeClaudeCommand(spec({ appendSystemPrompt: '' }))).not.toContain(
        '--append-system-prompt'
      )
    })

    it('composes QUESTION_FORMAT_PROMPT with the exact real spawn call, shell-quoted', () => {
      const cmd = composeClaudeCommand(spec({ appendSystemPrompt: QUESTION_FORMAT_PROMPT }))

      expect(cmd).toBe(
        `'${BIN}' --session-id '${SID}' -n 'x' --append-system-prompt ${shellQuote(QUESTION_FORMAT_PROMPT)}`
      )
    })
  })

  // The uploads folder (spec 2026-11-27 file transfer §1): `--add-dir <dir>…` after
  // `--allowedTools`, on both forms; absent or empty composes byte-identically to before.
  describe('the uploads folder (--add-dir)', () => {
    it.each([true, false])(
      'composes a quoted --add-dir after --allowedTools (resume: %s)',
      (resume) => {
        const cmd = composeClaudeCommand({
          ...spec({ resume, mcpConfigPaths: ['f.json'], allowedTools: 'x,y' }),
          addDirs: ['/u/uploads']
        })
        expect(cmd.endsWith(` --allowedTools 'x,y' --add-dir '/u/uploads'`)).toBe(true)
      }
    )

    it('comes before the template flags and the prompt on a new session', () => {
      const cmd = composeClaudeCommand({
        ...spec({ model: 'opus', initialPrompt: 'go' }),
        addDirs: ['/u/uploads']
      })
      expect(cmd).toBe(
        `'${BIN}' --session-id '${SID}' -n 'x' --add-dir '/u/uploads' --model 'opus' -- 'go'`
      )
    })

    it.each([true, false])('absent or empty composes byte-identically (resume: %s)', (resume) => {
      const base = spec({ resume, appendSystemPrompt: 'b', allowedTools: 't' })
      const before = composeClaudeCommand(base)
      expect(composeClaudeCommand({ ...base, addDirs: [] })).toBe(before)
      expect(composeClaudeCommand({ ...base, addDirs: [''] })).toBe(before)
      expect(before).not.toContain('--add-dir')
    })

    it.each([true, false])(
      'hands claude a spaced or quoted folder as ONE argument under a real shell (resume: %s)',
      (resume) => {
        const dir = mkdtempSync(join(tmpdir(), 'c9-adddir-'))
        try {
          const stub = join(dir, 'claude-stub.sh')
          writeFileSync(stub, '#!/bin/sh\nfor a in "$@"; do printf "%s\\0" "$a"; done\n')
          chmodSync(stub, 0o755)
          const marker = join(dir, 'pwned')
          const hostile = `/home/me/Application Support/it's $(touch '${marker}')/uploads`
          const cmd = composeClaudeCommand({
            ...spec({ resume, claudeCommand: stub, allowedTools: 'x' }),
            addDirs: ['/u/uploads', hostile]
          })
          const argv = execFileSync('/bin/sh', ['-l', '-c', cmd], { encoding: 'utf8' })
            .split('\0')
            .slice(0, -1)
          expect(argv).toEqual([
            resume ? '--resume' : '--session-id',
            SID,
            '-n',
            'x',
            '--allowedTools',
            'x',
            '--add-dir',
            '/u/uploads',
            hostile
          ])
          expect(existsSync(marker)).toBe(false)
        } finally {
          rmSync(dir, { recursive: true, force: true })
        }
      }
    )
  })
})
