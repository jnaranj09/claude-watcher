// `index.ts` gives the remote session its activity watch, on the hub and the terminal manager
// (spec 2026-12-23 phone chat composer, "Main"). The dep is optional, so a lost line would only
// mean still dots. The phone's `App.tsx` binds the frames to their store, with the same risk. No
// unit test reaches either file: the lines are read from their syntax trees.
import { resolve } from 'node:path'
import ts from 'typescript'
import { describe, expect, it } from 'vitest'
import { SRC, parseSource } from './sourceScan'

const INDEX = resolve(SRC, 'main/index.ts')
const PHONE_APP = resolve(SRC, '../mobile/App.tsx')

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

/** The arguments of each call of `bindActivity` in the phone's `App.tsx`. */
function phoneBinds(text?: string): string[] {
  const found: string[] = []
  const visit = (node: ts.Node): void => {
    if (ts.isCallExpression(node) && node.expression.getText() === 'bindActivity')
      found.push(node.arguments.map((a) => a.getText()).join(', '))
    ts.forEachChild(node, visit)
  }
  visit(parseSource(PHONE_APP, text))
  return found
}

describe('the phone’s activity store in App.tsx', () => {
  it('is bound to the client once', () => {
    expect(phoneBinds()).toEqual(['client'])
  })

  it('a lost bind is seen', () => {
    expect(phoneBinds('const unbindActivity = () => undefined')).toEqual([])
  })
})
