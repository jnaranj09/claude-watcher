// The renderer's ONE subscription to `past-sessions:changed` lives in the app entry
// (src/renderer/src/main.tsx), which no unit test imports: without this guard, deleting that line
// leaves every test green and an open Past page stops following phone edits (I14). It parses the
// file and needs a top-level call statement, so a comment or a string never satisfies it.
import { join } from 'node:path'
import { describe, expect, it } from 'vitest'
import ts from 'typescript'
import { SRC, parseSource } from './sourceScan'

const ENTRY = join(SRC, 'renderer/src/main.tsx')
const CALL = 'subscribePastSessionsChanged'

/** True when `sf` has a top-level statement that is exactly a call of `CALL`. */
function subscribesAtTopLevel(sf: ts.SourceFile): boolean {
  return sf.statements.some(
    (s) =>
      ts.isExpressionStatement(s) &&
      ts.isCallExpression(s.expression) &&
      ts.isIdentifier(s.expression.expression) &&
      s.expression.expression.text === CALL
  )
}

describe('the Past sessions push is subscribed in the app entry', () => {
  it('main.tsx calls subscribePastSessionsChanged() at top level', () => {
    expect(subscribesAtTopLevel(parseSource(ENTRY))).toBe(true)
  })

  it.each([
    ['only in a comment', `// ${CALL}()\nexport {}\n`],
    ['only in a string', `const s = '${CALL}()'\n`],
    ['inside a function nobody calls', `function f(): void {\n  ${CALL}()\n}\n`]
  ])('a probe with the call %s is not counted', (_label, text) => {
    expect(subscribesAtTopLevel(parseSource(join(SRC, 'probe.tsx'), text))).toBe(false)
  })
})
