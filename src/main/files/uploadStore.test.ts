import { Readable } from 'node:stream'
import {
  existsSync,
  mkdirSync,
  mkdtempSync,
  readdirSync,
  readFileSync,
  rmSync,
  statSync,
  writeFileSync
} from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { FILE_MAX_BYTES } from '../../shared/remote/files'
import { createUploadStore, safeName } from './uploadStore'

describe('safeName', () => {
  it('keeps a plain name and turns a space into _', () => {
    expect(safeName('my photo.jpg')).toBe('my_photo.jpg')
  })
  it('drops any folder part', () => {
    expect(safeName('../../etc/passwd')).toBe('passwd')
    expect(safeName('C:\\x\\y.txt')).toBe('y.txt')
  })
  it('never starts with a dot', () => {
    expect(safeName('.env')).toBe('_env')
  })
  it('refuses a name with nothing left', () => {
    expect(safeName('')).toBeNull()
    expect(safeName('/')).toBeNull()
  })
  it('cuts a 300-char name to 120 keeping the extension', () => {
    const out = safeName(`${'a'.repeat(300)}.png`)
    expect(out).toHaveLength(120)
    expect(out?.endsWith('.png')).toBe(true)
  })
  it('never ends in .part, even after the cut', () => {
    expect(safeName('x.part')).toBe('x.part_')
    expect(safeName(`${'a'.repeat(200)}.part`)?.endsWith('.part')).toBe(false)
  })
  it('keeps a cut name that ended in .part within 120 and ending in the rewritten suffix', () => {
    const out = safeName(`${'a'.repeat(200)}.part`)
    expect(out?.length).toBeLessThanOrEqual(120)
    expect(out?.endsWith('.part_')).toBe(true)
  })
  it('turns unicode into _', () => {
    expect(safeName('日本é.txt')).toBe('___.txt')
  })
})

describe('createUploadStore', () => {
  let dir: string
  let reports: string[]
  let logs: string[]
  let clock: number
  const make = (): ReturnType<typeof createUploadStore> =>
    createUploadStore({
      dir,
      now: () => clock,
      report: (c) => reports.push(c),
      log: (l) => logs.push(l)
    })
  beforeEach(() => {
    dir = mkdtempSync(join(tmpdir(), 'uploads-'))
    reports = []
    logs = []
    clock = 1_700_000_000_000
  })
  afterEach(() => rmSync(dir, { recursive: true, force: true }))

  it('streams to a .part, renames, with modes 0600 and 0700', async () => {
    const store = make()
    const res = await store.save('sid1', 'my photo.jpg', Readable.from([Buffer.from('hello')]), 5)
    const path = join(dir, 'uploads', 'sid1', `${clock.toString(36)}-my_photo.jpg`)
    expect(res).toEqual({ ok: true, path })
    expect(readFileSync(path, 'utf8')).toBe('hello')
    expect(statSync(path).mode & 0o777).toBe(0o600)
    expect(statSync(join(dir, 'uploads', 'sid1')).mode & 0o777).toBe(0o700)
    expect(readdirSync(join(dir, 'uploads', 'sid1')).some((n) => n.endsWith('.part'))).toBe(false)
    expect(path.split('/').pop()).not.toMatch(/\s/)
  })

  it('refuses a bad name and leaves the body to the caller (it answers, then closes)', async () => {
    const body = Readable.from([])
    const res = await make().save('sid1', '/', body, 0)
    expect(res).toEqual({ ok: false, code: 'name_invalid' })
    expect(body.destroyed).toBe(false)
  })

  it('refuses a declared length over the cap before reading', async () => {
    const body = new Readable({ read: vi.fn() })
    const res = await make().save('sid1', 'a.bin', body, FILE_MAX_BYTES + 1)
    expect(res).toEqual({ ok: false, code: 'too_large' })
    expect(body.readableFlowing).not.toBe(true)
    expect(body.destroyed).toBe(false)
    expect(existsSync(join(dir, 'uploads', 'sid1'))).toBe(false)
  })

  it('resolves too_large for a stream past the cap and leaves no file', async () => {
    const chunk = Buffer.alloc(1024 * 1024)
    async function* gen(): AsyncGenerator<Buffer> {
      for (let i = 0; i < 51; i++) yield chunk
      yield Buffer.alloc(1)
    }
    const body = Readable.from(gen())
    const res = await make().save('sid1', 'big.bin', body, null)
    expect(res).toEqual({ ok: false, code: 'too_large' })
    expect(body.destroyed).toBe(true)
    expect(readdirSync(join(dir, 'uploads', 'sid1'))).toEqual([])
  })

  it('resolves internal for a stream that errors mid-way and leaves no file', async () => {
    async function* gen(): AsyncGenerator<Buffer> {
      yield Buffer.from('abc')
      throw new Error('boom')
    }
    const res = await make().save('sid1', 'x.bin', Readable.from(gen()), null)
    expect(res).toEqual({ ok: false, code: 'internal' })
    expect(readdirSync(join(dir, 'uploads', 'sid1'))).toEqual([])
    expect(logs.join('\n')).not.toContain('boom')
  })

  it('a new store sweeps leftover .part files', () => {
    const folder = join(dir, 'uploads', 'old')
    mkdirSync(folder, { recursive: true })
    writeFileSync(join(folder, 'z-a.bin.part'), 'x')
    writeFileSync(join(folder, 'z-b.bin'), 'x')
    make()
    expect(readdirSync(folder)).toEqual(['z-b.bin'])
  })

  it('an upload named x.part survives a restart and stays indexed', async () => {
    const res = await make().save('a', 'x.part', Readable.from([Buffer.from('1')]), 1)
    const path = join(dir, 'uploads', 'a', `${clock.toString(36)}-x.part_`)
    expect(res).toEqual({ ok: true, path })
    const again = make()
    expect(existsSync(path)).toBe(true)
    again.removeSessions(['a'])
    expect(existsSync(path)).toBe(false)
  })

  it('does not reuse a name whose .part is in flight', async () => {
    const store = make()
    const folder = join(dir, 'uploads', 'a')
    mkdirSync(folder, { recursive: true })
    const taken = join(folder, `${clock.toString(36)}-f.txt.part`)
    writeFileSync(taken, 'other')
    const res = await store.save('a', 'f.txt', Readable.from([Buffer.from('1')]), 1)
    expect(res).toEqual({ ok: true, path: join(folder, `${(clock + 1).toString(36)}-f.txt`) })
    expect(readFileSync(taken, 'utf8')).toBe('other')
  })

  it('a tampered index naming a folder outside uploads is refused and deletes nothing', () => {
    const victim = join(dir, 'victim')
    mkdirSync(victim)
    writeFileSync(
      join(dir, 'claude-watcher-uploads.json'),
      JSON.stringify({ version: 1, sessions: { a: ['../victim'] } })
    )
    const store = make()
    expect(reports).toContain('corrupt_reset')
    store.removeSessions(['a'])
    expect(existsSync(victim)).toBe(true)
  })

  it('rebind then removeSessions removes the folder made under the old id', async () => {
    const store = make()
    await store.save('a', 'f.txt', Readable.from([Buffer.from('1')]), 1)
    store.rebind('a', 'b')
    store.removeSessions(['b'])
    expect(existsSync(join(dir, 'uploads', 'a'))).toBe(false)
  })

  it('keeps the index across a new store over the same dir', async () => {
    await make().save('a', 'f.txt', Readable.from([Buffer.from('1')]), 1)
    make().removeSessions(['a'])
    expect(existsSync(join(dir, 'uploads', 'a'))).toBe(false)
  })

  it('backs up a corrupt index, starts empty and reports corrupt_reset', () => {
    writeFileSync(join(dir, 'claude-watcher-uploads.json'), '{not json')
    const store = make()
    expect(reports).toContain('corrupt_reset')
    expect(readdirSync(dir).some((n) => n.includes('corrupt'))).toBe(true)
    expect(() => store.removeSessions(['nope'])).not.toThrow()
  })

  it('root is <dir>/uploads', () => {
    expect(make().root()).toBe(join(dir, 'uploads'))
  })

  it('a new store creates the uploads root with mode 0700, so --add-dir never names a missing folder', () => {
    make()
    const st = statSync(join(dir, 'uploads'))
    expect(st.isDirectory()).toBe(true)
    expect(st.mode & 0o777).toBe(0o700)
  })

  it('a root that cannot be created logs a code and the store still builds', () => {
    writeFileSync(join(dir, 'uploads'), 'not a folder')
    expect(() => make()).not.toThrow()
    expect(logs).toContain('[claude-watcher][uploads] code=uploads_root_failed')
  })
})
