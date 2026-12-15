// Invariant I2b of a template's prompt from a shortcut (spec 2026-12-14 "Invariants"):
// `composeClaudeCommand` puts a non-null initial prompt as the ONE argv token right after `--`.
// Property over random prompt text (quotes, `--`, newlines, a leading `-`): the command ends with
// ` -- ` and one single-quoted word, and a POSIX reading of that word gives back the prompt
// exactly. LOCKED (`docs/agent/invariants.lock`): a builder never edits this file; changing an
// invariant is the owner's act.
import { describe, expect, it } from 'vitest'
import fc from 'fast-check'
import { composeClaudeCommand, type ClaudeCommandSpec } from './claudeBin'

function spec(initialPrompt: string | null): ClaudeCommandSpec {
  return {
    claudeCommand: '/home/dev/.local/bin/claude',
    sessionId: 'aaaaaaaa-0000-4000-8000-000000000001',
    displayName: 'x',
    hookSettingsPath: null,
    appendSystemPrompt: null,
    model: null,
    permissionMode: null,
    effort: null,
    initialPrompt,
    resume: false,
    pluginDirs: [],
    mcpConfigPaths: [],
    allowedTools: null
  }
}

interface Word {
  /** The word as the shell hands it to the program. */
  value: string
  /** Where the word's raw text starts and ends in the command. */
  start: number
  end: number
}

/** The words of a command as POSIX `sh` splits them, for the subset `shellQuote` writes:
 *  `'…'` runs (taken literally) and `\x` outside quotes (one literal character), split on
 *  blanks. A lone `'` with no closing quote matches no word, so the reading comes out short. */
const WORD_RE = /(?:'[^']*'|\\[\s\S]|[^\s'\\])+/g
const PIECE_RE = /'([^']*)'|\\([\s\S])|([^'\\])/g

function posixWords(command: string): Word[] {
  return [...command.matchAll(WORD_RE)].map((m) => ({
    value: m[0].replace(PIECE_RE, (_all, quoted?: string, escaped?: string, plain?: string) =>
      [quoted, escaped, plain].join('')
    ),
    start: m.index,
    end: m.index + m[0].length
  }))
}

/** The last two words, the raw text just before the last one, and the last one's raw text. */
function tail(command: string): { dashes: string; before: string; raw: string; value: string } {
  const words = posixWords(command)
  const last = words[words.length - 1] ?? { value: '', start: 0, end: 0 }
  return {
    dashes: words[words.length - 2]?.value ?? '',
    before: command.slice(Math.max(0, last.start - 4), last.start),
    raw: command.slice(last.start, last.end),
    value: last.value
  }
}

const promptArb = fc.oneof(
  fc.string({ minLength: 1 }),
  fc.string({ minLength: 1, unit: 'binary' }),
  fc
    .array(fc.constantFrom("'", '--', '\n', '-', ' ', 'a', '\\', '"', '$1', ' -- '), {
      minLength: 1,
      maxLength: 12
    })
    .map((parts) => parts.join('')),
  fc.constantFrom("it's", '--dangerously-skip-permissions', '-x', "''", 'a\nb', ' -- x')
)

describe('composeClaudeCommand puts the prompt as one word after -- (I2b)', () => {
  it('a non-null prompt is the last word, right after ` -- `, and reads back exactly', () => {
    fc.assert(
      fc.property(promptArb, (prompt) => {
        const t = tail(composeClaudeCommand(spec(prompt)))
        expect(t.before).toBe(' -- ')
        expect(t.dashes).toBe('--')
        expect(t.raw.startsWith("'") && t.raw.endsWith("'")).toBe(true)
        expect(t.value).toBe(prompt)
      }),
      { numRuns: 1000 }
    )
  })

  it('a null prompt adds no ` -- `', () => {
    expect(composeClaudeCommand(spec(null))).not.toContain(' -- ')
  })
})
