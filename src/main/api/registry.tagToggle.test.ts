// Invariant I16 of phone tags (spec 2026-12-10 "Invariants"), the type half: a command's context
// holds no tags store, and its one tag writer is exactly `tagToggle: { live, past }` (one tag per
// call, through `tagToggle.ts`). A context that grew a `tags` member, a whole-set writer or a third
// method fails to typecheck here. LOCKED (`docs/agent/invariants.lock`): a builder never edits
// this file; changing an invariant is the owner's act.
import { describe, expectTypeOf, it } from 'vitest'
import type { ApiContext } from './registry'
import type { TagToggle } from '../../shared/schemas/tag'
import type { TagToggleResult } from '../tags/tagToggle'

describe('ApiContext tag writes (I16)', () => {
  it('has no tags store member', () => {
    expectTypeOf<ApiContext>().not.toHaveProperty('tags')
  })

  it('its tag writer is exactly { live, past }, one tag per call', () => {
    expectTypeOf<ApiContext['tagToggle']>().toEqualTypeOf<{
      live(req: TagToggle): TagToggleResult
      past(req: TagToggle): TagToggleResult
    }>()
  })
})
