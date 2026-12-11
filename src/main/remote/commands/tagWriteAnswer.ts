// The phone's answer to a tag write (`sessions.tag`, `past.tag`): the one tag write in main
// (`tags/tagToggle.ts`) answers a result; this maps it to the rpc's status and body, so the two
// commands cannot map a refusal differently. Nothing here logs.
import type { TagToggleOutput } from '../../../shared/schemas/tag'
import type { ApiErr, ApiResult } from '../../api/registry'
import type { TagToggleResult, TagWriteRefusal } from '../../tags/tagToggle'

function refusal(code: TagWriteRefusal): ApiErr {
  switch (code) {
    case 'session_not_found':
      return { ok: false, status: 404, code: 'session_not_found' }
    case 'already_open':
      return { ok: false, status: 409, code: 'already_open' }
    case 'tag_not_found':
      return { ok: false, status: 409, code: 'tag_not_found' }
    case 'tag_out_of_scope':
      return { ok: false, status: 409, code: 'tag_out_of_scope' }
    case 'store_write_failed':
      return { ok: false, status: 500, code: 'store_write_failed' }
  }
}

export function tagWriteAnswer(result: TagToggleResult): ApiResult<TagToggleOutput> {
  if (!result.ok) return refusal(result.code)
  return { ok: true, status: 200, body: { tagIds: result.tagIds } }
}
