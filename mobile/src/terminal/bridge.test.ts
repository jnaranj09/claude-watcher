import { describe, expect, it } from 'vitest'
import { pageScript, parsePageMessage } from './bridge'

describe('parsePageMessage', () => {
  it('accepts ready, resize and data', () => {
    expect(parsePageMessage('{"type":"ready","cols":50,"rows":20}')).toEqual({
      type: 'ready',
      cols: 50,
      rows: 20
    })
    expect(parsePageMessage('{"type":"resize","cols":40,"rows":18}')).toEqual({
      type: 'resize',
      cols: 40,
      rows: 18
    })
    expect(parsePageMessage('{"type":"data","data":"ls\\r"}')).toEqual({
      type: 'data',
      data: 'ls\r'
    })
  })

  it('accepts a selection, and an empty one for a cleared selection', () => {
    expect(parsePageMessage('{"type":"selection","text":"git status"}')).toEqual({
      type: 'selection',
      text: 'git status'
    })
    expect(parsePageMessage('{"type":"selection","text":""}')).toEqual({
      type: 'selection',
      text: ''
    })
  })

  it.each([
    ['not json', 'nope'],
    ['a selection with no text', '{"type":"selection"}'],
    ['an unknown type', '{"type":"eval","code":"x"}'],
    ['an extra field', '{"type":"ready","cols":50,"rows":20,"x":1}'],
    ['a size below 2', '{"type":"ready","cols":1,"rows":20}'],
    [
      'a width under the phone minimum (a bogus 2 x 2 must never reach the pty)',
      '{"type":"ready","cols":2,"rows":2}'
    ],
    ['a height under the phone minimum', '{"type":"resize","cols":50,"rows":2}'],
    ['a size above 1000', '{"type":"resize","cols":50,"rows":1001}'],
    ['a fractional size', '{"type":"resize","cols":50.5,"rows":20}'],
    ['empty data', '{"type":"data","data":""}'],
    [
      'data over the protocol input cap',
      JSON.stringify({ type: 'data', data: 'x'.repeat(256 * 1024 + 1) })
    ]
  ])('drops %s', (_name, text) => {
    expect(parsePageMessage(text)).toBeNull()
  })
})

describe('a paste', () => {
  it('over 4 KiB is not dropped: the cap is the protocol input cap', () => {
    const paste = 'x'.repeat(100 * 1024)
    expect(parsePageMessage(JSON.stringify({ type: 'data', data: paste }))).toEqual({
      type: 'data',
      data: paste
    })
  })

  it('the page can say it could not measure the screen', () => {
    expect(parsePageMessage('{"type":"unavailable"}')).toEqual({ type: 'unavailable' })
  })
})

describe('pageScript', () => {
  it('calls the page function with its arguments as JSON and ends with true', () => {
    expect(pageScript({ type: 'write', data: 'hi' })).toBe(
      'window.__cw && window.__cw.write({"data":"hi"});true;'
    )
  })

  it('cannot be broken out of by terminal bytes', () => {
    const script = pageScript({ type: 'write', data: '"});alert(1);("\u2028\n' })
    expect(script).not.toContain('\u2028')
    expect(script).not.toContain('\n')
    // The injected text stays inside one JSON string: evaluating the call's argument gives the bytes back.
    const argument = /^window\.__cw && window\.__cw\.write\((.*)\);true;$/.exec(script)?.[1] ?? ''
    expect(JSON.parse(argument)).toEqual({ data: '"});alert(1);("\u2028\n' })
  })
})
