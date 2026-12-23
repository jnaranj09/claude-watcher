// `index.ts` binds the phone's Send and Stop (`ApiContext.phoneChat`) to the one send wiring, and
// hands that wiring the whole terminal manager: its `input` is optional in the wiring's type, so
// without it Stop would compile and never send its Esc, answering `session_not_live` instead. No
// unit test reaches `index.ts`, so both are read from its syntax tree.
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

/** The `terminals:` property of each `createSendWiring({ … })` call of the source. */
function terminalsGiven(text?: string): string[] {
  const found: string[] = []
  const visit = (node: ts.Node): void => {
    if (ts.isCallExpression(node) && node.expression.getText() === 'createSendWiring') {
      const [deps] = node.arguments
      if (deps !== undefined && ts.isObjectLiteralExpression(deps))
        for (const p of deps.properties)
          if (p.name?.getText() === 'terminals') found.push(p.getText())
    }
    ts.forEachChild(node, visit)
  }
  visit(parseSource(INDEX, text))
  return found
}

const MANAGER = ['terminals: () => terminalManager']

describe('the send wiring’s terminals in index.ts', () => {
  it('is the whole terminal manager', () => {
    expect(terminalsGiven()).toEqual(MANAGER)
  })

  it('a send-only object is seen', () => {
    const narrowed = 'createSendWiring({ terminals: () => ({ readScreen, writeSend }) })'
    expect(terminalsGiven(narrowed)).not.toEqual(MANAGER)
  })
})
