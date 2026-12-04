// Drift test (maintainability rule 2): the phone's `claude_version` line for a refused Past
// sessions Open (`REMOTE_TERMS.pastClaudeVersion`) is typed a second time beside the desktop's
// (`pastSessionsView.ts` `ERROR_COPY.claude_version`). Both must say the same sentence.
import { describe, expect, it } from 'vitest'
import { REMOTE_TERMS } from '../../../../shared/copy/remoteTerms'
import { pastSessionErrorMessage } from './pastSessionsView'

describe('the claude_version sentence for a refused Open', () => {
  it("the phone's line is the desktop's", () => {
    expect(REMOTE_TERMS.pastClaudeVersion()).toBe(
      pastSessionErrorMessage(new Error('claude_version'))
    )
  })
})
