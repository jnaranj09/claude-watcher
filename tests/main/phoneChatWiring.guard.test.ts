// `index.ts` binds the phone's Send and Stop (`ApiContext.phoneChat`) to the one send wiring. No
// unit test reaches `index.ts`, so the binding is read from its syntax tree.
import { resolve } from 'node:path'
import ts from 'typescript'
import { describe, expect, it } from 'vitest'
import { SRC, parseSource } from './sourceScan'

const INDEX = resolve(SRC, 'main/index.ts')

/** Each `phoneChat: { … }` of the source, as its `name: value` pairs. */
function bindings(text?: string): string[][] {
  const found: string[][] = []
  const visit = (node: ts.Node): void => {
    if (
      ts.isPropertyAssignment(node) &&
      node.name.getText() === 'phoneChat' &&
      ts.isObjectLiteralExpression(node.initializer)
    )
      found.push(node.initializer.properties.map((p) => p.getText()))
    ts.forEachChild(node, visit)
  }
  visit(parseSource(INDEX, text))
  return found
}

const WANT = [['send: sendWiring.sendFromPhone', 'stop: sendWiring.stopFromPhone']]

describe('phoneChat wiring in index.ts', () => {
  it('binds send and stop to the send wiring', () => {
    expect(bindings()).toEqual(WANT)
  })

  it('a swapped binding is seen', () => {
    const swapped =
      'const c = { phoneChat: { send: sendWiring.stopFromPhone, stop: sendWiring.sendFromPhone } }'
    expect(bindings(swapped)).not.toEqual(WANT)
  })
})
