// Remote command `past.tag` (spec 2026-12-10 phone tags): one tag on or off on an ended record. The
// body is the record id, the tag id and on/off only (`TagToggleSchema`, `.strict()`, parsed once by
// `runRpc`); never a whole set, never a tag name. A record that is live again is `already_open`; a
// disk that refuses the write is 500 `store_write_failed` and the record is unchanged. The one tag
// write is `ctx.tagToggle.past` (`tags/tagToggle.ts`). Answers the record's tags after the write.
import { EmptySchema } from '../../../shared/schemas/api'
import { TagToggleOutputSchema, TagToggleSchema } from '../../../shared/schemas/tag'
import { defineCommand } from '../../api/registry'
import { tagWriteAnswer } from './tagWriteAnswer'

export const pastTagCommand = defineCommand({
  id: 'past.tag',
  mirrors: ['pastSessionTag'],
  method: 'POST',
  path: '/remote/past/tag',
  summary: 'Turn one tag on or off on a past session',
  params: EmptySchema,
  query: EmptySchema,
  body: TagToggleSchema,
  output: TagToggleOutputSchema,
  successStatus: 200,
  errorStatuses: [400, 404, 409, 500],
  async handler(ctx, { body }) {
    return tagWriteAnswer(ctx.tagToggle.past(body))
  }
})
