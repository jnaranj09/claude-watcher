// The Past row's Tags sheet (spec 2026-12-10 phone tags, F3): a `Dialog` sheet titled with the
// record's name, the subtitle `Tags`, the shared `TagChecklist` writing through `past.tag`, the hint
// and `Done`. Back, the scrim and `Done` close it. The screen closes it when the record leaves the
// list (M1/M2); the checklist shows the row's `tagIds`, which the `past.changed` reload keeps fresh.
import { pastTagRefusalCopy } from '@shared/copy/tagTerms'
import type { RemotePastSession } from '@shared/schemas/pastSession'
import { WORDS } from '../copy'
import { Button } from '../ui/Button'
import { Dialog } from '../ui/Dialog'
import { useClient } from './ClientContext'
import { tagPastSession } from './remoteData'
import { TagChecklist } from './TagChecklist'

export interface PastTagsSheetProps {
  record: RemotePastSession
  /** The workspace the Past screen shows: decides which tags are offered. */
  workspaceId: string
  onClose: () => void
}

export function PastTagsSheet({
  record,
  workspaceId,
  onClose
}: PastTagsSheetProps): React.JSX.Element {
  const client = useClient()
  return (
    <Dialog
      visible
      variant="sheet"
      title={record.name}
      subtitle={WORDS.tagsRow}
      onDismiss={onClose}
      actions={<Button label={WORDS.done} onPress={onClose} />}
    >
      <TagChecklist
        sessionId={record.id}
        workspaceId={workspaceId}
        tagIds={record.tagIds}
        write={(req) => tagPastSession(client, req)}
        refusalCopy={pastTagRefusalCopy}
      />
    </Dialog>
  )
}
