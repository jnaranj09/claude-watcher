// Ctrl+click on a file path (spec 2026-11-27 §3): the renderer hands main the text it saw and its
// terminal id. Never a folder: main resolves against its own record of the terminal's folder.
import { z } from 'zod'

export const PathCheckSchema = z
  .object({
    terminalId: z.string().min(1).max(200),
    candidates: z.array(z.string().min(1).max(4096)).max(50)
  })
  .strict()

export const PathOpenSchema = z
  .object({
    terminalId: z.string().min(1).max(200),
    text: z.string().min(1).max(4096)
  })
  .strict()
