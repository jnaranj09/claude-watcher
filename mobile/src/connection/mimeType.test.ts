// The type a downloaded file is saved and opened as. The desktop always sends
// `application/octet-stream`, which Android hands to the wrong app (a PDF went to a wallet's pass
// importer): the name's extension decides then. A real type from the server is kept.
import { describe, expect, it } from 'vitest'
import { mimeForDownload } from './mimeType'

const OCTET = 'application/octet-stream'

describe('mimeForDownload', () => {
  it.each([
    ['report.pdf', 'application/pdf'],
    ['REPORT.PDF', 'application/pdf'],
    ['shot.png', 'image/png'],
    ['photo.JPG', 'image/jpeg'],
    ['notes.txt', 'text/plain'],
    ['clip.mp4', 'video/mp4'],
    ['a.tar.gz', 'application/gzip']
  ])('an octet-stream %s is %s', (name, type) => {
    expect(mimeForDownload(OCTET, name)).toBe(type)
  })

  it('a missing type is read from the extension too', () => {
    expect(mimeForDownload(null, 'report.pdf')).toBe('application/pdf')
  })

  it('an octet-stream with parameters still falls back to the extension', () => {
    expect(mimeForDownload('Application/Octet-Stream; charset=binary', 'a.pdf')).toBe(
      'application/pdf'
    )
  })

  it.each([['data.zzz'], ['noext'], ['.pdf'], ['trailing.']])(
    'an unknown or missing extension (%s) stays octet-stream',
    (name) => {
      expect(mimeForDownload(OCTET, name)).toBe(OCTET)
      expect(mimeForDownload(null, name)).toBe(OCTET)
    }
  )

  it('a real type from the server is kept', () => {
    expect(mimeForDownload('image/png', 'report.pdf')).toBe('image/png')
  })
})
