// Hermes has no `new Function`: zod must not compile its schemas. zod chooses JIT when a schema is
// BUILT, so `zodConfig` has to run before `@shared/remote/protocol` loads, whichever module is the
// entry. This loads `client` fresh and counts `Function` constructor calls over one parse.
import { afterEach, describe, expect, it, vi } from 'vitest'

describe('jitless in the real import order', () => {
  afterEach(() => vi.resetModules())

  it('importing client and parsing a main frame never calls `new Function`', async () => {
    vi.resetModules()
    const RealFunction = globalThis.Function
    let calls = 0
    const counting = new Proxy(RealFunction, {
      construct(target, args, newTarget) {
        calls++
        return Reflect.construct(target, args, newTarget)
      },
      apply(target, thisArg, args) {
        calls++
        return Reflect.apply(target, thisArg, args)
      }
    })
    globalThis.Function = counting as FunctionConstructor
    try {
      await import('./client')
      const { parseMainFrame } = await import('./frames')
      const parsed = parseMainFrame(
        JSON.stringify({ type: 'terminal.output', terminalId: 't1', data: 'x' })
      )
      expect(parsed.ok).toBe(true)
    } finally {
      globalThis.Function = RealFunction
    }
    expect(calls).toBe(0)
  })
})
