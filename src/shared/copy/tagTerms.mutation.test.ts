// The tag words and refusal lookups are exact: a changed word or a lookup that falls through to the
// wrong text is what a phone and the desktop would both show the operator.
import { describe, expect, it } from 'vitest'
import {
  GLOBAL_LABEL,
  LIVE_TAG_REFUSAL_COPY,
  PAST_TAG_REFUSAL_COPY,
  TAGS_LABEL,
  TAG_NOT_FOUND_COPY,
  TAG_WRITE_FALLBACK,
  liveTagRefusalCopy,
  pastTagRefusalCopy
} from './tagTerms'
import { STORE_WRITE_FAILED_COPY } from './storageTerms'

describe('tag words', () => {
  it('are the words the operator reads', () => {
    expect(TAGS_LABEL).toBe('Tags')
    expect(GLOBAL_LABEL).toBe('Global')
    expect(TAG_WRITE_FALLBACK).toBe('Could not update tags.')
    expect(TAG_NOT_FOUND_COPY).toBe('That tag no longer exists.')
  })
})

describe('pastTagRefusalCopy', () => {
  it.each([
    ['tag_not_found', 'That tag no longer exists.'],
    ['session_not_found', 'That session is no longer in the history'],
    ['already_open', 'That session is already open'],
    ['store_write_failed', STORE_WRITE_FAILED_COPY]
  ])('maps %s to its words', (code, words) => {
    expect(pastTagRefusalCopy(code)).toBe(words)
    expect(PAST_TAG_REFUSAL_COPY[code as keyof typeof PAST_TAG_REFUSAL_COPY]).toBe(words)
  })

  it('answers an unknown code, and an inherited object key, with the fallback', () => {
    expect(pastTagRefusalCopy('nope')).toBe(TAG_WRITE_FALLBACK)
    expect(pastTagRefusalCopy('toString')).toBe(TAG_WRITE_FALLBACK)
    expect(pastTagRefusalCopy('')).toBe(TAG_WRITE_FALLBACK)
  })
})

describe('liveTagRefusalCopy', () => {
  it.each([
    ['session_not_found', 'That session is no longer running.'],
    ['tag_not_found', 'That tag no longer exists.']
  ])('maps %s to its words', (code, words) => {
    expect(liveTagRefusalCopy(code)).toBe(words)
    expect(LIVE_TAG_REFUSAL_COPY[code]).toBe(words)
  })

  it('has no entry for a Past-only code and falls back for it', () => {
    expect(liveTagRefusalCopy('already_open')).toBe(TAG_WRITE_FALLBACK)
    expect(liveTagRefusalCopy('constructor')).toBe(TAG_WRITE_FALLBACK)
    expect(Object.keys(LIVE_TAG_REFUSAL_COPY).sort()).toEqual([
      'session_not_found',
      'tag_not_found'
    ])
  })
})
