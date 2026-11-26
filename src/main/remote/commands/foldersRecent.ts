// Remote command `folders.recent`: the folders a phone may launch into besides a typed one. Main
// computes them from its own records (`ApiContext.recentFolders`); the phone never sends one it
// was not handed.
import { EmptySchema, FoldersRecentOutputSchema } from '../../../shared/schemas/api'
import { defineCommand } from '../../api/registry'

export const foldersRecentCommand = defineCommand({
  id: 'folders.recent',
  method: 'GET',
  path: '/remote/folders/recent',
  summary: 'The recent project folders, newest first, at most 10',
  params: EmptySchema,
  query: EmptySchema,
  body: null,
  output: FoldersRecentOutputSchema,
  successStatus: 200,
  errorStatuses: [400],
  async handler(ctx) {
    return { ok: true, status: 200, body: { folders: ctx.recentFolders() } }
  }
})
