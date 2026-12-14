// The phone's tag pill × (spec 2026-12-10 `### Texts`): its TalkBack name keeps the tag's name as
// typed, unlike `removeFilterLabel`, which lower-cases a type's label.
import { describe, expect, it } from 'vitest'
import { removeTagFilterLabel } from './filterTerms'

describe('removeTagFilterLabel', () => {
  it('names the tag as typed: Remove the <name> tag filter', () => {
    expect(removeTagFilterLabel('Prod API')).toBe('Remove the Prod API tag filter')
  })
})
