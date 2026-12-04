// The banner card for the passing connection states, from `connectionView`; renders nothing for the
// states that have a page, a pill, or nothing to say.
import { WORDS } from '../copy'
import { useConnectionStore } from '../connection/state'
import { ConnectionCard } from '../ui/ConnectionCard'
import { useClient } from './ClientContext'
import { connectionView } from './connectionNotice'
import { useTryAgain } from './useTryAgain'

export function ConnectionBanner(): React.JSX.Element | null {
  const client = useClient()
  const state = useConnectionStore((s) => s.state)
  const lastContactAt = useConnectionStore((s) => s.lastContactAt)
  const lastTriedAt = useConnectionStore((s) => s.lastTriedAt)
  const { busy, tryAgain } = useTryAgain(client)
  const view = connectionView(state, lastContactAt, lastTriedAt)
  if (view.kind !== 'banner') return null
  return (
    <ConnectionCard
      tone={view.tone}
      title={view.title}
      detail={view.detail}
      meta={view.meta}
      working={state === 'connecting'}
      busy={busy}
      {...(view.retry ? { actionLabel: WORDS.tryAgain, onAction: tryAgain } : {})}
      testID="connection-notice"
    />
  )
}
