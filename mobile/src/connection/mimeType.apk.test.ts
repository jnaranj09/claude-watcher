// Open on a downloaded APK must offer Android's package installer (owner report 2026-11-27): it is
// offered only for the package-archive type.
import { describe, expect, it } from 'vitest'
import { mimeForDownload } from './mimeType'

describe('mimeForDownload: an APK', () => {
  it.each([null, 'application/octet-stream'])(
    'an .apk sent as %s is saved as a package archive',
    (sent) => {
      expect(mimeForDownload(sent, 'app-release.APK')).toBe(
        'application/vnd.android.package-archive'
      )
    }
  )
})
