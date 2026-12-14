// Remote command `sessions.tag` (spec 2026-12-10 phone tags): one tag on or off on a live card. The
// body is the id, the tag id and on/off only (`TagToggleSchema`, `.strict()`, parsed once by
// `runRpc`); never a whole set, never a tag name. Existence and scope are main's checks, in the one
// tag write (`ctx.tagToggle.live`, `tags/tagToggle.ts`). Answers the card's tags after the write.
import { EmptySchema } from '../../../shared/schemas/api'
import { TagToggleOutputSchema, TagToggleSchema } from '../../../shared/schemas/tag'
import { defineCommand } from '../../api/registry'
import { tagWriteAnswer } from './tagWriteAnswer'

export const sessionsTagCommand = defineCommand({
  id: 'sessions.tag',
  mirrors: ['sessionTag'],
  method: 'POST',
  path: '/remote/sessions/tag',
  summary: 'Turn one tag on or off on a live session',
  params: EmptySchema,
  query: EmptySchema,
  body: TagToggleSchema,
  output: TagToggleOutputSchema,
  successStatus: 200,
  errorStatuses: [400, 404, 409, 500],
  async handler(ctx, { body }) {
    return tagWriteAnswer(ctx.tagToggle.live(body))
  }
})
