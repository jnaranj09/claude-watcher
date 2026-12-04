import { describe, expect, it } from 'vitest'
import {
  DOWNLOAD_ERROR_CODES,
  FILE_MAX_BYTES,
  FILE_NAME_HEADER,
  FILE_NAME_MAX,
  FileOfferSchema,
  OFFERS_PER_SESSION,
  OFFER_TTL_MS,
  REMOTE_FILES_PATH,
  UPLOAD_ERROR_CODES,
  UploadAnswerSchema
} from './files'

const OFFER = {
  id: 'a'.repeat(32),
  terminalId: 't1',
  name: 'report.pdf',
  size: 1024,
  offeredAt: 1_700_000_000_000,
  state: 'open'
}

describe('file transfer contract', () => {
  it('holds the spec values', () => {
    expect(FILE_MAX_BYTES).toBe(50 * 1024 * 1024)
    expect(OFFERS_PER_SESSION).toBe(20)
    expect(OFFER_TTL_MS).toBe(86_400_000)
    expect(REMOTE_FILES_PATH).toBe('/v1/remote/files')
    expect(FILE_NAME_HEADER).toBe('x-file-name')
    expect(FILE_NAME_MAX).toBe(255)
  })

  it('lists the error codes', () => {
    expect(UPLOAD_ERROR_CODES).toEqual([
      'terminal_not_found',
      'too_large',
      'name_invalid',
      'disk_full',
      'internal'
    ])
    expect(DOWNLOAD_ERROR_CODES).toEqual(['offer_not_found', 'file_gone', 'too_large'])
  })

  it('FileOfferSchema accepts a valid offer', () => {
    expect(FileOfferSchema.safeParse(OFFER).success).toBe(true)
    expect(FileOfferSchema.safeParse({ ...OFFER, size: FILE_MAX_BYTES }).success).toBe(true)
  })

  it.each([
    ['a short id', { id: 'abc' }],
    ['an uppercase id', { id: 'A'.repeat(32) }],
    ['a size over the cap', { size: FILE_MAX_BYTES + 1 }],
    ['an extra key', { extra: 1 }],
    ['an unknown state', { state: 'gone' }]
  ])('FileOfferSchema refuses %s', (_name, patch) => {
    expect(FileOfferSchema.safeParse({ ...OFFER, ...patch }).success).toBe(false)
  })

  it('UploadAnswerSchema wants a path and nothing else', () => {
    expect(UploadAnswerSchema.safeParse({}).success).toBe(false)
    expect(UploadAnswerSchema.safeParse({ path: '' }).success).toBe(false)
    expect(UploadAnswerSchema.safeParse({ path: '/a/b', x: 1 }).success).toBe(false)
    expect(UploadAnswerSchema.safeParse({ path: '/a/b' }).success).toBe(true)
  })
})
