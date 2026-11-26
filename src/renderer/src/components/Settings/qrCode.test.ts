import { describe, it, expect } from 'vitest'
import qrcode from 'qrcode-generator'
import { qrCode } from './qrCode'

/** Paint the path's rectangles (`M<x> <y>h<n>v1h-<n>z`) into a grid. */
function paint(path: string, size: number): boolean[][] {
  const grid = Array.from({ length: size }, () => Array<boolean>(size).fill(false))
  const re = /M(\d+) (\d+)h(\d+)v1h-\3z/g
  let left = path
  for (const m of path.matchAll(re)) {
    const [x, y, n] = [Number(m[1]), Number(m[2]), Number(m[3])]
    for (let i = 0; i < n; i++) {
      const row = grid[y]
      if (row !== undefined) row[x + i] = true
    }
    left = left.replace(m[0], '')
  }
  expect(left).toBe('') // nothing in the path but those rectangles
  return grid
}

describe('qrCode', () => {
  const text = JSON.stringify({ v: 1, host: '100.101.102.103', port: 9283, code: 'ab'.repeat(32) })

  it('the path paints exactly the dark modules of the encoder', () => {
    const { path, size } = qrCode(text)
    const reference = qrcode(0, 'M')
    reference.addData(text)
    reference.make()
    expect(size).toBe(reference.getModuleCount())
    const grid = paint(path, size)
    for (let r = 0; r < size; r++) {
      for (let c = 0; c < size; c++) expect(grid[r]?.[c]).toBe(reference.isDark(r, c))
    }
  })

  it('has the three finder squares: the corner module is dark', () => {
    const { path, size } = qrCode(text)
    const grid = paint(path, size)
    expect(grid[0]?.[0]).toBe(true)
    expect(grid[0]?.[size - 1]).toBe(true)
    expect(grid[size - 1]?.[0]).toBe(true)
  })

  it('is deterministic and differs for different text', () => {
    expect(qrCode(text)).toEqual(qrCode(text))
    expect(qrCode(text).path).not.toBe(qrCode(text + 'x').path)
  })

  it('a pairing payload fits the encoder', () => {
    expect(qrCode(text).size).toBeLessThanOrEqual(57) // version 10 at most
  })
})
