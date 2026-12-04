// The states where nothing works until the phone acts (device removed, update the app, bad
// address): a full page with one big action (owner pick, device pass). Words: `connectionView`.
import { View } from 'react-native'
import { WORDS } from '../copy'
import { StatePage } from '../ui/StatePage'
import { TopBar } from '../ui/TopBar'
import { useColors } from '../ui/theme'
import type { ConnectionView } from './connectionNotice'

export interface StateScreenProps {
  view: Extract<ConnectionView, { kind: 'page' }>
  /** `Scan the code`: pair again. */
  onPairAgain: () => void
}

export function StateScreen({ view, onPairAgain }: StateScreenProps): React.JSX.Element {
  const c = useColors()
  return (
    <View style={{ flex: 1, backgroundColor: c.bg }}>
      <TopBar title={WORDS.sessions} />
      <StatePage
        title={view.title}
        detail={view.detail}
        {...(view.pair ? { actionLabel: WORDS.scanTheCode, onAction: onPairAgain } : {})}
      />
    </View>
  )
}
