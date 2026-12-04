// A pass-through `node:fs/promises` for tests that must see every file handle closed: `open` is
// wrapped so each handle's `close` calls are counted, and `beforeOpen` (when set) can hold an open
// back so a test can act in that window. NOT a `.test.ts` on purpose (the `remote/test/testRemote.ts`
// precedent): more than one test file mocks with it.
//
//   const spy = vi.hoisted((): OpenSpy => ({ handles: [], beforeOpen: null }))
//   vi.mock('node:fs/promises', async (importOriginal) =>
//     (await import('../files/test/closeCountingFs')).closeCountingFs(await importOriginal(), spy))
import type * as FsPromises from 'node:fs/promises'

export interface OpenSpy {
  /** One record per handle opened, in order. */
  handles: { closes: number }[]
  /** Awaited before each real open, when set. */
  beforeOpen: (() => Promise<void>) | null
}

export function closeCountingFs(
  actual: typeof FsPromises,
  spy: OpenSpy
): typeof FsPromises & { default: typeof FsPromises } {
  const open = (async (...args: Parameters<typeof actual.open>) => {
    if (spy.beforeOpen !== null) await spy.beforeOpen()
    const handle = await actual.open(...args)
    const record = { closes: 0 }
    spy.handles.push(record)
    const close = handle.close.bind(handle)
    handle.close = async () => {
      record.closes += 1
      return close()
    }
    return handle
  }) as typeof actual.open
  return { ...actual, default: { ...actual, open }, open }
}
