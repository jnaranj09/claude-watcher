// The Chat layer's status row (spec 2026-12-16 "Phone" Status row; D44, E12, G12, I21): the board
// card of this terminal, the LAST one in board order (so during the `/clear` moment, the new
// session's), read through `sessionStatusLine`, the helper the terminal screen's subtitle reads
// too. Needs you is gold (`needsInk`, with a 2 dp top rule) and offers `Terminal`, which hands the
// operator back to the terminal to answer (Chat has no Allow or Deny). While the desktop does not
// answer, the row says what the subtitle says (`screenStatusLine`) in grey, with no status mark, rule
// or button: no status is drawn as live (mobile-design.md). No card for the terminal (the session
// left): no row. `Stop` is its neighbour in `ChatLayer`, never inside it: the row's text is only the
// status.
import { View } from 'react-native'
import { WORDS } from '../copy'
import { useConnectionStore } from '../connection/state'
import { selectByTerminal, useBoardStore } from '../screens/boardStore'
import { screenStatusLine, statusOf, subtitleTone } from '../screens/sessionModel'
import { Button } from '../ui/Button'
import { StatusMark } from '../ui/StatusMark'
import { Text } from '../ui/Text'
import { useColors } from '../ui/theme'
import { size, space } from '../ui/tokens'

export interface ChatStatusRowProps {
  terminalId: string
  /** `Terminal` on a Needs-you row: show the terminal. */
  onTerminal: () => void
}

export function ChatStatusRow({
  terminalId,
  onTerminal
}: ChatStatusRowProps): React.JSX.Element | null {
  const c = useColors()
  const card = useBoardStore((s) => selectByTerminal(s.sessions, terminalId))
  const state = useConnectionStore((s) => s.state)
  if (card === undefined) return null
  const connected = state === 'connected'
  const needsYou = connected && card.column === 'needs-you'
  return (
    <View
      testID="chat-status-row"
      style={{
        flex: 1,
        flexDirection: 'row',
        alignItems: 'center',
        gap: space.md,
        paddingHorizontal: space.lg,
        paddingVertical: space.sm,
        backgroundColor: c.surf,
        borderTopWidth: needsYou ? size.outlineFocus : size.hairline,
        borderTopColor: needsYou ? c.needsInk : c.outlineVar
      }}
    >
      {connected ? <StatusMark status={statusOf(card)} /> : null}
      <View style={{ flex: 1, minWidth: 0 }}>
        <Text variant="titleSmall" tone={subtitleTone(card.column, connected)} numberOfLines={1}>
          {screenStatusLine(state, card)}
        </Text>
      </View>
      {needsYou ? <Button label={WORDS.terminal} variant="filled" onPress={onTerminal} /> : null}
    </View>
  )
}
