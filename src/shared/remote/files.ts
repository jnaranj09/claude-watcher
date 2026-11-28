// The file transfer between the phone, the desktop and claude (spec 2026-11-27-file-transfer).
// Shared by main, the phone app and the `files.offers` frame in `protocol.ts`. Only zod may be
// imported under `src/shared/`.
import { z } from 'zod'

/** The size cap both ways: 50 MB. */
export const FILE_MAX_BYTES = 50 * 1024 * 1024
/** At most this many offers per session. */
export const OFFERS_PER_SESSION = 20
/** An offer expires after 24 h. */
export const OFFER_TTL_MS = 24 * 60 * 60 * 1000
/** The most offers one `files.offers` frame carries; main sends the newest ones. */
export const OFFERS_FRAME_MAX = 500

/** `POST ?terminal=<terminalId>` uploads; `GET /<offerId>` downloads. */
export const REMOTE_FILES_PATH = '/v1/remote/files'
/** The upload's file name, `encodeURIComponent`-ed. */
export const FILE_NAME_HEADER = 'x-file-name'
/** The longest file name an upload or an offer carries. */
export const FILE_NAME_MAX = 255

/** The upload route's refusal codes (404, 413, 400, 507, 500). */
export const UPLOAD_ERROR_CODES = [
  'terminal_not_found',
  'too_large',
  'name_invalid',
  'disk_full',
  'internal'
] as const
export type UploadErrorCode = (typeof UPLOAD_ERROR_CODES)[number]

/** The download route's refusal codes (404, 410, 413). */
export const DOWNLOAD_ERROR_CODES = ['offer_not_found', 'file_gone', 'too_large'] as const
export type DownloadErrorCode = (typeof DOWNLOAD_ERROR_CODES)[number]

/** The upload's 200 body: the absolute path on the desktop. */
export const UploadAnswerSchema = z.object({ path: z.string().min(1) }).strict()

/** A file claude offered to the phone. */
export const FileOfferSchema = z
  .object({
    id: z.string().regex(/^[0-9a-f]{32}$/),
    terminalId: z.string().min(1).max(200),
    name: z.string().min(1).max(FILE_NAME_MAX),
    size: z.number().int().min(0).max(FILE_MAX_BYTES),
    offeredAt: z.number().int(),
    state: z.enum(['open', 'expired'])
  })
  .strict()
export type FileOffer = z.infer<typeof FileOfferSchema>
