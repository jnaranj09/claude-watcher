// Share into a session, mockup E (owner pick): another app shared one or more files into the phone
// app. The bar's ✕ (or back) drops the share; under it a card per file (name and size), then the
// desktop's sessions grouped `Needs you` / `Working` / `Idle` with their status marks. Tapping one
// selects it, and `Upload to <session>` puts the files into that terminal's compose box and opens
// it: nothing reaches claude until the owner taps Send there. While the desktop does not answer the
// body shows the connection notice and no list (a status is never shown as live).
import { useCallback, useState } from 'react'
import { ScrollView, View } from 'react-native'
import { WORDS } from '../copy'
import closePng from '../../assets/icons/close.png'
import { uploadFile } from '../connection/files'
import type { SharedFile } from '../connection/filesNative'
import { useConnectionStore } from '../connection/state'
import { Button } from '../ui/Button'
import { EmptyState } from '../ui/EmptyState'
import { ListItem } from '../ui/ListItem'
import { SectionHeader } from '../ui/SectionHeader'
import { StatusMark } from '../ui/StatusMark'
import { Text } from '../ui/Text'
import { TopBar } from '../ui/TopBar'
import { useSafeAreaInsets } from '../ui/insets'
import { useColors } from '../ui/theme'
import { shape, size, space } from '../ui/tokens'
import { useBoardStore } from './boardStore'
import { ConnectionBanner } from './ConnectionBanner'
import { sizeText } from './offersStore'
import { statusOf } from './sessionModel'
import { cancelShare, shareView, uploadShared } from './shareFlow'
import { useBack } from './useBack'

export function ShareScreen({ files }: { files: SharedFile[] }): React.JSX.Element {
  const c = useColors()
  const insets = useSafeAreaInsets()
  const state = useConnectionStore((s) => s.state)
  const sessions = useBoardStore((s) => s.sessions)
  const [picked, setPicked] = useState<string | null>(null)

  useBack(
    useCallback(() => {
      cancelShare()
      return true
    }, [])
  )

  const view = shareView(state, sessions)
  const listed = view.kind === 'list' ? view.groups.flatMap((g) => g.sessions) : []
  // A picked session that left the board (or a lost connection) leaves nothing to upload to.
  const target = listed.find((s) => s.terminalId === picked)

  return (
    <View style={{ flex: 1, backgroundColor: c.bg }}>
      <TopBar
        title={WORDS.sendToWhichSession}
        leading={{ icon: closePng, label: WORDS.cancel, onPress: cancelShare }}
      />
      <View style={{ paddingHorizontal: space.lg, paddingTop: space.sm, gap: space.sm }}>
        {files.map((f) => (
          <View
            key={f.uri}
            style={{
              padding: space.md,
              gap: space.xs,
              borderRadius: shape.lg,
              borderWidth: size.hairline,
              borderColor: c.outlineVar,
              backgroundColor: c.surf
            }}
          >
            <Text variant="titleSmall" numberOfLines={1}>
              {f.name}
            </Text>
            <Text variant="bodySmall" tone="onVar">
              {sizeText(f.size)}
            </Text>
          </View>
        ))}
      </View>
      <ConnectionBanner />
      {view.kind === 'notice' ? (
        <EmptyState icon="noAnswer" text={WORDS.sessionsShowHere} />
      ) : view.groups.length === 0 ? (
        <EmptyState icon="idle" text={WORDS.emptyColumn} />
      ) : (
        <ScrollView
          style={{ flex: 1 }}
          contentContainerStyle={{ paddingBottom: space.lg, gap: space.sm }}
        >
          {view.groups.map((group) => (
            <View key={group.key}>
              <SectionHeader
                label={group.label}
                count={group.sessions.length}
                tone={group.key === 'needs-you' ? 'needsInk' : 'onVar'}
              />
              {group.sessions.map((s) => (
                <ListItem
                  key={s.id}
                  title={s.sessionName}
                  supporting={s.projectPath}
                  selected={s.terminalId === picked}
                  leading={<StatusMark status={statusOf(s)} />}
                  accessibilityLabel={`${s.sessionName}, ${group.label}`}
                  onPress={() => setPicked(s.terminalId)}
                />
              ))}
            </View>
          ))}
        </ScrollView>
      )}
      {target !== undefined ? (
        <View
          style={{
            paddingHorizontal: space.lg,
            paddingTop: space.md,
            paddingBottom: space.md + insets.bottom,
            borderTopWidth: size.hairline,
            borderTopColor: c.outlineVar
          }}
        >
          <Button
            label={WORDS.uploadTo(target.sessionName)}
            onPress={() => void uploadShared(target.terminalId, files, uploadFile)}
          />
        </View>
      ) : null}
    </View>
  )
}
