// A second pass over the same rule as `copyTerms.guard.test.ts` (technical-taste §4): no renderer
// file types a `terms.ts` word by hand. That guard reads strings with one regex, which pairs a
// stray backtick (one in a trailing `// comment`) with the next one and swallows real code, so a
// word typed after it goes unseen (`Confirm delete` in ManageDialogParts.tsx did). This one reads
// left to right, skipping comments and strings in order, so a backtick in a comment pairs with
// nothing. It adds a case; it does not change the first guard.
import { readdirSync, readFileSync, statSync } from 'node:fs'
import { join, relative } from 'node:path'
import { describe, it, expect } from 'vitest'
import * as terms from './terms'

const RENDERER = join(process.cwd(), 'src/renderer/src')
const SELF = join(RENDERER, 'copy/terms.ts')

function sourceFiles(dir: string): string[] {
  return readdirSync(dir).flatMap((name) => {
    const path = join(dir, name)
    if (statSync(path).isDirectory()) return name === 'test' ? [] : sourceFiles(path)
    if (!/\.tsx?$/.test(name) || /\.test\.tsx?$/.test(name) || name.endsWith('.d.ts')) return []
    return path === SELF ? [] : [path]
  })
}

/** Index after the comment that starts at `i`, or `i` when none starts there. */
function skipComment(code: string, i: number): number {
  if (code[i] !== '/') return i
  if (code[i + 1] === '/') {
    const end = code.indexOf('\n', i)
    return end < 0 ? code.length : end
  }
  if (code[i + 1] === '*') {
    const end = code.indexOf('*/', i + 2)
    return end < 0 ? code.length : end + 2
  }
  return i
}

/** The string that starts at the quote `code[i]`, and the index after it. */
function readString(code: string, i: number): { text: string; next: number } {
  const quote = code[i]
  let j = i + 1
  let text = ''
  while (j < code.length && code[j] !== quote) {
    if (code[j] === '\\') {
      text += code[j + 1] ?? ''
      j += 2
    } else if (quote !== '`' && code[j] === '\n') {
      break
    } else {
      text += code[j]
      j++
    }
  }
  return { text, next: j + 1 }
}

/** Quoted strings (no `${}` templates) and JSX text, with every comment skipped in order. */
export function scanTexts(code: string): string[] {
  const out: string[] = []
  let i = 0
  while (i < code.length) {
    const afterComment = skipComment(code, i)
    if (afterComment !== i) {
      i = afterComment
    } else if (code[i] === "'" || code[i] === '"' || code[i] === '`') {
      const { text, next } = readString(code, i)
      if (!text.includes('${')) out.push(text)
      i = next
    } else {
      i++
    }
  }
  for (const m of code.matchAll(/>([^<>{}]+)</g)) out.push(m[1] ?? '')
  return out.map((t) => t.trim()).filter((t) => t !== '')
}

const words = new Set<string>(
  Object.values(terms).flatMap((group) => Object.values(group).filter((v) => typeof v === 'string'))
)

describe('scanTexts', () => {
  it('is not fooled by a backtick in a trailing comment', () => {
    const src = "const a = 1 // see `x`\nconst label = 'Confirm delete'\nconst b = `y` // `z`\n"
    expect(scanTexts(src)).toContain('Confirm delete')
  })

  it('skips comments and reads JSX text', () => {
    expect(scanTexts("/* 'Hidden' */ // 'Hidden'\n<b title='Shown'>Text</b>")).toEqual([
      'Shown',
      'Text'
    ])
  })
})

describe('copy/terms.ts — one source per word (comment-safe pass)', () => {
  it('no renderer file types a terms.ts word by hand', () => {
    const typed = sourceFiles(RENDERER).flatMap((file) =>
      scanTexts(readFileSync(file, 'utf8'))
        .filter((t) => words.has(t))
        .map((t) => `${relative(RENDERER, file)}: "${t}"`)
    )
    expect(typed).toEqual([])
  })
})
