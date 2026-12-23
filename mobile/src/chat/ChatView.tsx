// The Chat view of one target (spec 2026-12-16 "Phone": Show more, Scroll and `New messages`,
// Failed with items held; `### States`; machines M1 and M2). It reads the target's `chatStore`
// entry; the screen that shows it opens and closes that entry and feeds its mode. It only shows the
// conversation: nothing of its own sends anything to claude (the message box, Stop and the `tail`
// are `ChatLayer`'s).
//
// - First load (nothing held, a pull running): a spinner and `Loading the conversation.`.
// - Failed: the Banner with `Try again` sits above the held items; with nothing held it is the whole
//   body. A Past session whose transcript is gone shows `pastTranscriptMissing` with no Try again.
// - Empty (shown, nothing held, no `earlier`): the shared `EmptyState` (the idle moon and the empty
//   line).
// - `tail` (the live view's pending messages and dots) is drawn in the list after the items. With
//   nothing held it takes the place of the spinner and of the empty line, and stands under the
//   failed banner.
// - A new `sendingId` is a Send: the list scrolls to the end.
// - At the top: `Show more` while `earlier` is set, or the gap line in its place.
// - A failed copy, or a link no app opened, shows its one line above the body until a later copy
//   succeeds or the newest item changes.
// - Opening, or a new item while at the bottom, scrolls to the bottom; a new item while scrolled up
//   keeps the list still and shows a `New messages` chip that scrolls down.
// - A list at the bottom stays there when its viewport shrinks (the keyboard, the notice, the box).
import { useEffect, useRef, useState, type ComponentRef, type ReactNode } from 'react'
import {
  ActivityIndicator,
  ScrollView,
  View,
  type NativeScrollEvent,
  type NativeSyntheticEvent
} from 'react-native'
import type { ChatTarget } from '@shared/remote/chat'
import { WORDS } from '../copy'
import { Banner } from '../ui/Banner'
import { Button } from '../ui/Button'
import { EmptyState } from '../ui/EmptyState'
import { Text } from '../ui/Text'
import { useColors } from '../ui/theme'
import { space } from '../ui/tokens'
import { ChatItemView } from './ChatItemView'
import { chatKey, useChatStore, type ChatEntry } from './chatStore'

/** How close to the end (dp) still counts as "at the bottom". */
const BOTTOM_SLACK = space.xxxl

/** The failed view's line, and whether `Try again` is offered. */
function failedLine(entry: ChatEntry): { line: string; retry: boolean } {
  if (entry.failure === 'transcript_missing') {
    return entry.target.kind === 'past'
      ? { line: WORDS.pastTranscriptMissing, retry: false }
      : { line: WORDS.chatNotFound, retry: true }
  }
  return { line: WORDS.chatLoadFailed, retry: true }
}

function FailedBanner({ entry, onRetry }: { entry: ChatEntry; onRetry: () => void }) {
  const { line, retry } = failedLine(entry)
  return retry ? (
    <Banner tone="error" lines={[line]} actionLabel={WORDS.tryAgain} onAction={onRetry} />
  ) : (
    <Banner tone="error" lines={[line]} />
  )
}

function Centered({ children }: { children: React.ReactNode }): React.JSX.Element {
  return (
    <View
      style={{
        flex: 1,
        alignItems: 'center',
        justifyContent: 'center',
        gap: space.lg,
        padding: space.xxl
      }}
    >
      {children}
    </View>
  )
}

export interface ChatViewProps {
  target: ChatTarget
  /** Undefined when there is nothing to draw after the items. */
  tail?: ReactNode
  /** The message being sent; null when none is. */
  sendingId?: number | null
}

export function ChatView({ target, tail, sendingId = null }: ChatViewProps): React.JSX.Element {
  const c = useColors()
  const key = chatKey(target)
  const entry = useChatStore((s) => s.entries[key])
  const [notice, setNotice] = useState<string | null>(null)
  const scroll = useRef<ComponentRef<typeof ScrollView>>(null)
  const [atBottom, setAtBottom] = useState(true)
  const [chip, setChip] = useState(false)
  const lastId = entry?.items[entry.items.length - 1]?.id ?? null
  const [shownLast, setShownLast] = useState(lastId)

  // A new newest item (adjusting state while rendering, not in an effect): a copy's failure line
  // belonged to the conversation as it was, so it goes; scrolled up, the chip offers the new one.
  if (lastId !== shownLast) {
    setShownLast(lastId)
    setNotice(null)
    if (shownLast !== null && lastId !== null && !atBottom) setChip(true)
  }

  // A Send goes to the end, wherever the list was read.
  const [shownSending, setShownSending] = useState(sendingId)
  if (sendingId !== shownSending) {
    setShownSending(sendingId)
    if (sendingId !== null) {
      setChip(false)
      setAtBottom(true)
    }
  }
  useEffect(() => {
    if (sendingId !== null) scroll.current?.scrollToEnd({ animated: false })
  }, [sendingId])

  const toBottom = (): void => {
    setChip(false)
    setAtBottom(true)
    scroll.current?.scrollToEnd({ animated: true })
  }

  const onScroll = (e: NativeSyntheticEvent<NativeScrollEvent>): void => {
    const { contentOffset, contentSize, layoutMeasurement } = e.nativeEvent
    const bottom = contentOffset.y + layoutMeasurement.height >= contentSize.height - BOTTOM_SLACK
    setAtBottom(bottom)
    if (bottom) setChip(false)
  }

  // Opening, a new item and a smaller viewport, while at the bottom, land at the end.
  const stayAtBottom = (): void => {
    if (atBottom) scroll.current?.scrollToEnd({ animated: false })
  }

  // Android still has the old viewport height inside `onLayout`: the end it knows is one row short
  // when the box grew by one, so the list goes to the end again on the next frame.
  const viewportChanged = (): void => {
    stayAtBottom()
    if (atBottom) requestAnimationFrame(() => scroll.current?.scrollToEnd({ animated: false }))
  }

  const retry = (): void => useChatStore.getState().ask(key)
  const showMore = (): void => useChatStore.getState().showMore(key)

  const body = ((): React.JSX.Element => {
    if (entry === undefined) return <Centered>{null}</Centered>
    const bare = entry.items.length === 0 && tail === undefined
    if (bare && entry.phase === 'failed') return <FailedBanner entry={entry} onRetry={retry} />
    if (bare && entry.phase === 'loading') {
      return (
        <Centered>
          <ActivityIndicator color={c.onVar} />
          <Text variant="bodyMedium" tone="onVar">
            {WORDS.chatLoading}
          </Text>
        </Centered>
      )
    }
    if (bare && entry.earlier === null && !entry.gap) {
      return (
        <EmptyState
          icon="idle"
          text={target.kind === 'live' ? WORDS.chatEmptyLive : WORDS.chatEmptyPast}
        />
      )
    }
    return (
      <View style={{ flex: 1 }}>
        {entry.phase === 'failed' ? <FailedBanner entry={entry} onRetry={retry} /> : null}
        {entry.earlierPhase === 'failed' ? (
          <Banner tone="error" lines={[WORDS.chatLoadFailed]} />
        ) : null}
        <ScrollView
          ref={scroll}
          testID="chat-list"
          onScroll={onScroll}
          scrollEventThrottle={16}
          onContentSizeChange={stayAtBottom}
          onLayout={viewportChanged}
          maintainVisibleContentPosition={{ minIndexForVisible: 0 }}
          contentContainerStyle={{ gap: space.xxl, padding: space.lg }}
        >
          {entry.gap ? (
            <Text variant="bodySmall" tone="onVar">
              {WORDS.chatGap}
            </Text>
          ) : entry.earlier !== null ? (
            <View style={{ alignItems: 'center' }}>
              <Button
                label={WORDS.showMore}
                variant="text"
                busy={entry.earlierPhase === 'loading'}
                onPress={showMore}
                testID="chat-show-more"
              />
            </View>
          ) : null}
          {entry.items.map((item) => (
            <ChatItemView
              key={item.id}
              item={item}
              target={target}
              onCopyFailed={setNotice}
              onCopied={() => setNotice(null)}
            />
          ))}
          {tail}
        </ScrollView>
        {chip ? (
          <View
            style={{
              position: 'absolute',
              bottom: space.lg,
              left: 0,
              right: 0,
              alignItems: 'center'
            }}
          >
            <Button
              label={WORDS.newMessages}
              variant="tonal"
              onPress={toBottom}
              testID="chat-new-messages"
            />
          </View>
        ) : null}
      </View>
    )
  })()

  return (
    <View testID="chat-view" style={{ flex: 1, backgroundColor: c.bg }}>
      {notice !== null ? <Banner tone="error" lines={[notice]} /> : null}
      {body}
    </View>
  )
}
