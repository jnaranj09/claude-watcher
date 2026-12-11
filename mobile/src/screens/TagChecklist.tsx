// The tag picker both Tags sheets draw (spec 2026-12-10 phone tags, M1): one `CheckRow` per tag the
// session's workspace may show, `Global` first. A press sends ONE toggle; the row is busy until the
// answer, then shows the answer's `tagIds` at once (never an optimistic flip). A refusal or a lost
// link leaves the box as it was and shows one `Banner` line from `refusalCopy(code)`; any press
// clears it. The row states and the banner live in this component's own state; a closed sheet
// (unmounted) drops a late answer, and a tag that left the list drops its answer too.
import { useEffect, useRef, useState } from 'react'
import { ActivityIndicator, View } from 'react-native'
import type { TagToggle } from '@shared/schemas/tag'
import { RpcError } from '../connection/rpc'
import { WORDS } from '../copy'
import { Banner } from '../ui/Banner'
import { CheckRow } from '../ui/CheckRow'
import { TagChip } from '../ui/TagChip'
import { Text } from '../ui/Text'
import { useColors } from '../ui/theme'
import { space } from '../ui/tokens'
import { selectVisibleTags, useTagsStore } from './tagsStore'

export interface TagChecklistProps {
  /** The session's or record's id: the toggle's `id`. */
  sessionId: string
  /** The session's own workspace: decides which tags are offered. */
  workspaceId: string
  /** The tags it holds now (a live session's, kept fresh by `state.delta`). */
  tagIds: readonly string[]
  /** One tag write; resolves with the tags after it, rejects with `RpcError` carrying main's code. */
  write(req: TagToggle): Promise<string[]>
  /** The refusal words for a code (live or Past map); anything unknown says `Could not update tags.` */
  refusalCopy(code: string): string
  /** Called with the answer's `tagIds` while the checklist is still open (Past reloads its row). */
  onTagIds?(ids: string[]): void
}

export function TagChecklist({
  sessionId,
  workspaceId,
  tagIds,
  write,
  refusalCopy,
  onTagIds
}: TagChecklistProps): React.JSX.Element {
  const c = useColors()
  const tags = useTagsStore((s) => s.tags)
  // The tags whose write is running: one row's press never blocks another's.
  const [busyIds, setBusyIds] = useState<ReadonlySet<string>>(new Set())
  const [banner, setBanner] = useState<string | null>(null)
  // The last answer, shown until `tagIds` itself changes (a delta or a reload agrees with it).
  const [answer, setAnswer] = useState<string[] | null>(null)
  const propKey = tagIds.join('\u0000')
  const [seenKey, setSeenKey] = useState(propKey)
  if (seenKey !== propKey) {
    setSeenKey(propKey)
    setAnswer(null)
  }
  const alive = useRef(true)
  useEffect(() => {
    alive.current = true
    return () => {
      alive.current = false
    }
  }, [])

  if (tags === null) {
    return (
      <View style={{ paddingVertical: space.lg, alignItems: 'center' }}>
        <ActivityIndicator color={c.onVar} />
      </View>
    )
  }
  const visible = selectVisibleTags(tags, workspaceId)
  if (visible.length === 0) {
    return (
      <Text variant="bodyMedium" tone="onVar">
        {WORDS.tagsEmpty}
      </Text>
    )
  }
  const held = answer ?? tagIds
  const setBusy = (tagId: string, on: boolean): void =>
    setBusyIds((ids) => {
      const next = new Set(ids)
      if (on) next.add(tagId)
      else next.delete(tagId)
      return next
    })

  const press = (tagId: string): void => {
    setBanner(null)
    setBusy(tagId, true)
    void write({ id: sessionId, tagId, on: !held.includes(tagId) }).then(
      (ids) => {
        if (!alive.current) return
        setBusy(tagId, false)
        // The tag left the list while the write ran: its answer is dropped.
        if (
          !selectVisibleTags(useTagsStore.getState().tags, workspaceId).some((t) => t.id === tagId)
        )
          return
        setAnswer(ids)
        onTagIds?.(ids)
      },
      (error: unknown) => {
        if (!alive.current) return
        setBusy(tagId, false)
        setBanner(refusalCopy(error instanceof RpcError ? error.code : ''))
      }
    )
  }

  return (
    <View>
      {banner !== null ? <Banner inset={false} tone="error" lines={[banner]} /> : null}
      {visible.map((tag) => {
        const global = tag.workspaceId === null
        return (
          <CheckRow
            key={tag.id}
            label={tag.name}
            content={<TagChip tag={tag} />}
            checked={held.includes(tag.id)}
            busy={busyIds.has(tag.id)}
            {...(global ? { endText: WORDS.global } : {})}
            accessibilityLabel={global ? `${tag.name}, ${WORDS.global}` : tag.name}
            onPress={() => press(tag.id)}
          />
        )
      })}
      <Text variant="bodyMedium" tone="onVar">
        {WORDS.tagsHint}
      </Text>
    </View>
  )
}
