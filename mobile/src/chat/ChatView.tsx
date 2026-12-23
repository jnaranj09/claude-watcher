// The Chat view of one target (spec 2026-12-16 "Phone": Show more, Scroll and `New messages`,
// Failed with items held; `### States`; machines M1 and M2). It reads the target's `chatStore`
// entry; the screen that shows it opens and closes that entry and feeds its mode. It only shows the
// conversation: no control here sends anything to claude (the message box and Stop are `ChatLayer`'s).
//
// - First load (nothing held, a pull running): a spinner and `Loading the conversation.`.
// - Failed: the Banner with `Try again` sits above the held items; with nothing held it is the whole
//   body. A Past session whose transcript is gone shows `pastTranscriptMissing` with no Try again.
// - Empty (shown, nothing held, no `earlier`): the shared `EmptyState` (the idle moon and the empty
//   line), plus `Terminal` under it on a live view.
// - At the top: `Show more` while `earlier` is set, or the gap line in its place.
// - A failed copy, or a link no app opened, shows its one line above the body until a later copy
//   succeeds or the newest item changes.
// - Opening, or a new item while at the bottom, scrolls to the bottom; a new item while scrolled up
//   keeps the list still and shows a `New messages` chip that scrolls down.
// - A list at the bottom stays there when its viewport shrinks (the keyboard, the notice, the box).
import { useRef, useState, type ComponentRef } from 'react'
import {
  ActivityIndicator,
  ScrollView,
  View,
  type NativeScrollEvent,
  type NativeSyntheticEvent
} from 'react-native'
import type { ChatTarget } from '@shared/remote/chat'
import { WORDS } from '../copy'
import { useNavStore } from '../screens/navStore'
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

export function ChatView({ target }: { target: ChatTarget }): React.JSX.Element {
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

  const retry = (): void => useChatStore.getState().ask(key)
  const showMore = (): void => useChatStore.getState().showMore(key)
  const toTerminal = (): void => {
    if (target.kind === 'live') useNavStore.getState().setMode(target.terminalId, 'terminal')
  }

  const body = ((): React.JSX.Element => {
    if (entry === undefined) return <Centered>{null}</Centered>
    const held = entry.items.length > 0
    if (!held && entry.phase === 'failed') return <FailedBanner entry={entry} onRetry={retry} />
    if (!held && entry.phase === 'loading') {
      return (
        <Centered>
          <ActivityIndicator color={c.onVar} />
          <Text variant="bodyMedium" tone="onVar">
            {WORDS.chatLoading}
          </Text>
        </Centered>
      )
    }
    if (!held && entry.earlier === null && !entry.gap) {
      return (
        <EmptyState
          icon="idle"
          text={target.kind === 'live' ? WORDS.chatEmptyLive : WORDS.chatEmptyPast}
          {...(target.kind === 'live'
            ? { action: <Button label={WORDS.terminal} variant="tonal" onPress={toTerminal} /> }
            : {})}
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
          onScroll={onScroll}
          scrollEventThrottle={16}
          onContentSizeChange={stayAtBottom}
          onLayout={stayAtBottom}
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
