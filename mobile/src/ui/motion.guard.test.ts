// Motion bans (phone-motion design D1, D9, D10), read from the TypeScript AST so a comment or a
// string never hides or fakes a hit: no `Animated` from `react-native` (Reanimated only), no
// `ReduceMotion.Never|Always` (the system setting always wins), and `withRepeat` only in
// `PullIndicator.tsx` and `ActivityDots.tsx` (the two looping animations).
import { readdirSync, readFileSync } from 'node:fs'
import { join, relative, sep } from 'node:path'
import { fileURLToPath } from 'node:url'
import ts from 'typescript'
import { describe, expect, it } from 'vitest'

const mobileRoot = fileURLToPath(new URL('../../', import.meta.url))
const REPEAT_OWNERS = new Set(['PullIndicator.tsx', 'ActivityDots.tsx'])

function walk(dir: string, out: string[]): void {
  for (const e of readdirSync(dir, { withFileTypes: true })) {
    const p = join(dir, e.name)
    if (e.isDirectory()) walk(p, out)
    else if (
      /\.(ts|tsx)$/.test(e.name) &&
      !/\.test\.(ts|tsx)$/.test(e.name) &&
      !e.name.endsWith('.d.ts')
    )
      out.push(p)
  }
}

function sourceFiles(): string[] {
  const out: string[] = [join(mobileRoot, 'App.tsx')]
  walk(join(mobileRoot, 'src'), out)
  return out
}

/** The ban violations in one source text; `file` is its base name. */
function violations(source: string, file: string): string[] {
  const sf = ts.createSourceFile(file, source, ts.ScriptTarget.Latest, true, ts.ScriptKind.TSX)
  const found: string[] = []
  const visit = (node: ts.Node): void => {
    if (
      ts.isImportDeclaration(node) &&
      ts.isStringLiteral(node.moduleSpecifier) &&
      node.moduleSpecifier.text === 'react-native'
    ) {
      const bindings = node.importClause?.namedBindings
      if (bindings !== undefined && ts.isNamedImports(bindings)) {
        for (const el of bindings.elements) {
          if ((el.propertyName ?? el.name).text === 'Animated')
            found.push('animated-from-react-native')
        }
      }
    }
    if (
      ts.isPropertyAccessExpression(node) &&
      ts.isIdentifier(node.expression) &&
      node.expression.text === 'ReduceMotion' &&
      (node.name.text === 'Never' || node.name.text === 'Always')
    ) {
      found.push('reduce-motion-override')
    }
    if (
      ts.isCallExpression(node) &&
      ts.isIdentifier(node.expression) &&
      node.expression.text === 'withRepeat' &&
      !REPEAT_OWNERS.has(file)
    ) {
      found.push('with-repeat-outside-pull-indicator')
    }
    ts.forEachChild(node, visit)
  }
  visit(sf)
  return found
}

describe('motion guard', () => {
  it('walks real files', () => {
    expect(sourceFiles().length).toBeGreaterThan(10)
  })

  it('finds no banned motion use in the phone app', () => {
    const hits = sourceFiles().flatMap((f) =>
      violations(readFileSync(f, 'utf8'), f.split(sep).pop() ?? f).map(
        (v) => `${relative(mobileRoot, f)}: ${v}`
      )
    )
    expect(hits).toEqual([])
  })

  describe('non-vacuity', () => {
    it('catches Animated imported from react-native', () => {
      expect(violations("import { View, Animated } from 'react-native'", 'X.tsx')).toEqual([
        'animated-from-react-native'
      ])
    })
    it('catches an aliased Animated import', () => {
      expect(violations("import { Animated as A } from 'react-native'", 'X.tsx')).toEqual([
        'animated-from-react-native'
      ])
    })
    it('allows Animated from Reanimated', () => {
      expect(violations("import Animated from 'react-native-reanimated'", 'X.tsx')).toEqual([])
    })
    it('catches ReduceMotion.Never and Always', () => {
      expect(violations('const a = ReduceMotion.Never', 'X.tsx')).toEqual([
        'reduce-motion-override'
      ])
      expect(violations('const a = ReduceMotion.Always', 'X.tsx')).toEqual([
        'reduce-motion-override'
      ])
      expect(violations('const a = ReduceMotion.System', 'X.tsx')).toEqual([])
    })
    it('catches withRepeat outside its two owners only', () => {
      expect(violations('withRepeat(x, -1)', 'Other.tsx')).toEqual([
        'with-repeat-outside-pull-indicator'
      ])
      expect(violations('withRepeat(x, -1)', 'PullIndicator.tsx')).toEqual([])
      expect(violations('withRepeat(x, -1)', 'ActivityDots.tsx')).toEqual([])
    })
    it('is not fooled by comments or strings', () => {
      expect(violations("// withRepeat(x)\nconst s = 'ReduceMotion.Never'", 'X.tsx')).toEqual([])
    })
  })
})
