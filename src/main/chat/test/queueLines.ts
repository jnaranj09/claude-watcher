// Line makers for the F23 chat tests (spec 2026-12-23 phone chat composer, I5 and I9): claude's
// `queue-operation` lines and its `queued_command` attachment lines, in the shapes claude 2.1.357
// writes. Generated text only. A helper beside the locked `transcriptBuilder.ts`; LOCKED with the
// tests that use it (`docs/agent/invariants.lock`): a builder never edits this file.
import { nextUuid, type Built, type LineOpts } from './transcriptBuilder'

const SESSION_ID = '0f230000-0000-4000-8000-000000000001'
const STAMP = '2026-12-23T10:00:00.000Z'

/** One `queue-operation` line: no uuid, not on the parent chain. `content` absent: claude wrote
 *  none. */
export function queueOperation(
  operation: 'enqueue' | 'dequeue' | 'remove' | 'popAll',
  content?: string
): Built {
  return {
    uuid: '',
    line: JSON.stringify({
      type: 'queue-operation',
      operation,
      timestamp: STAMP,
      sessionId: SESSION_ID,
      ...(content === undefined ? {} : { content }),
      ...(operation === 'remove' ? { reason: 'absorbed_mid_turn' } : {})
    })
  }
}

export interface QueuedCommandFields {
  /** Laid over the human `queued_command` attachment. */
  attachment?: Record<string, unknown>
  /** Laid over the line itself. */
  line?: Record<string, unknown>
}

/** The `attachment` line of a message claude took in the middle of a turn: on the parent chain. */
export function queuedCommand(
  prompt: unknown,
  opts: LineOpts,
  fields: QueuedCommandFields = {}
): Built {
  const uuid = opts.uuid ?? nextUuid()
  return {
    uuid,
    line: JSON.stringify({
      parentUuid: opts.parentUuid,
      isSidechain: opts.isSidechain ?? false,
      userType: 'external',
      cwd: '/work/project',
      sessionId: SESSION_ID,
      version: '2.1.357',
      type: 'attachment',
      attachment: {
        type: 'queued_command',
        prompt,
        commandMode: 'prompt',
        origin: { kind: 'human' },
        ...fields.attachment
      },
      ...fields.line,
      uuid,
      timestamp: STAMP
    })
  }
}
