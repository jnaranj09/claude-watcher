// The type a downloaded file is saved to Downloads and opened as. The desktop sends every offer as
// `application/octet-stream`; saved and opened with that type, Android offers the wrong apps (a PDF
// went to a wallet's pass importer). So a missing or octet-stream type is read from the name's
// extension here, in JS, where a plain test pins it (Android's `MimeTypeMap` needs Robolectric
// in a JVM test). An extension not in the table stays octet-stream, as before.

const OCTET = 'application/octet-stream'

const BY_EXTENSION: Readonly<Record<string, string>> = {
  pdf: 'application/pdf',
  png: 'image/png',
  jpg: 'image/jpeg',
  jpeg: 'image/jpeg',
  gif: 'image/gif',
  webp: 'image/webp',
  heic: 'image/heic',
  svg: 'image/svg+xml',
  bmp: 'image/bmp',
  txt: 'text/plain',
  log: 'text/plain',
  md: 'text/markdown',
  csv: 'text/csv',
  html: 'text/html',
  htm: 'text/html',
  xml: 'text/xml',
  json: 'application/json',
  zip: 'application/zip',
  gz: 'application/gzip',
  tar: 'application/x-tar',
  mp4: 'video/mp4',
  mov: 'video/quicktime',
  webm: 'video/webm',
  mp3: 'audio/mpeg',
  m4a: 'audio/mp4',
  wav: 'audio/wav',
  ogg: 'audio/ogg',
  doc: 'application/msword',
  docx: 'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
  xls: 'application/vnd.ms-excel',
  xlsx: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
  ppt: 'application/vnd.ms-powerpoint',
  pptx: 'application/vnd.openxmlformats-officedocument.presentationml.presentation',
  // Android's package installer is offered only for this type (the app declares
  // REQUEST_INSTALL_PACKAGES, or the installer refuses an APK opened from it).
  apk: 'application/vnd.android.package-archive'
}

/** The server's type when it names one; else the type of the name's extension; else octet-stream. */
export function mimeForDownload(contentType: string | null, name: string): string {
  const type = contentType?.split(';')[0]?.trim().toLowerCase() ?? ''
  if (contentType !== null && type !== '' && type !== OCTET) return contentType
  const dot = name.lastIndexOf('.')
  if (dot <= 0) return OCTET
  return BY_EXTENSION[name.slice(dot + 1).toLowerCase()] ?? OCTET
}
