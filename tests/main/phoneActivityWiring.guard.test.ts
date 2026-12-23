// `index.ts` gives the remote session its activity watch, on the hub and the terminal manager
// (spec 2026-12-23 phone chat composer, "Main"). The dep is optional, so a lost line would only
// mean still dots. No unit test reaches `index.ts`: the line is read from its syntax tree.
import { resolve } from 'node:path'
import ts from 'typescript'
import { describe, expect, it } from 'vitest'
import { SRC, parseSource } from './sourceScan'

const INDEX = resolve(SRC, 'main/index.ts')

/** The `activity:` property of each `sessionDeps: …` of the source. */
function activityGiven(text?: string): string[] {
  const found: string[] = []
  const inside = (node: ts.Node): void => {
    if (ts.isPropertyAssignment(node) && node.name.getText() === 'activity')
      found.push(node.initializer.getText())
    ts.forEachChild(node, inside)
  }
  const visit = (node: ts.Node): void => {
    if (ts.isPropertyAssignment(node) && node.name.getText() === 'sessionDeps') inside(node)
    else ts.forEachChild(node, visit)
  }
  visit(parseSource(INDEX, text))
  return found
}

const WANT = ['createChatActivity({ hub, terminals: terminalManager })']

describe('the phone’s activity watch in index.ts', () => {
  it('is built on the hub and the terminal manager', () => {
    expect(activityGiven()).toEqual(WANT)
  })

  it('a session with no watch is seen', () => {
    expect(activityGiven('wireRemote({ sessionDeps: () => ({ hub }) })')).not.toEqual(WANT)
  })
})
