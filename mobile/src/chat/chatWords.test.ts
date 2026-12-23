// The words of the pending bubbles and the dots (spec 2026-12-23 "Texts"), letter for letter: they
// say what the app knows, never that claude is stuck or that an unanswered text was not sent.
import { expect, it } from 'vitest'
import { WORDS } from '../copy'

it.each([
  [WORDS.sendingMessage, 'Sending'],
  [WORDS.queued, 'Queued'],
  [WORDS.notSent, 'Not sent'],
  [WORDS.mayHaveArrived, 'No answer. It may have arrived.'],
  [WORDS.tapToEdit, 'Tap the message to edit it.'],
  [WORDS.claudeWorking, 'Claude is working.'],
  [WORDS.nothingNewFor('20s'), 'Nothing new for 20s']
])('%s', (word, wanted) => {
  expect(word).toBe(wanted)
})
