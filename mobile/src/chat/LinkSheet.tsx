// The sheet a chat link opens (spec 2026-12-16 "Phone" Links; D29, E18, I13): the parsed host as
// its title, the parsed URL under it, `Open link` and `Cancel`. `Open link` opens exactly the URL
// the sheet shows, never the message's raw `href`. The caller mounts it only while a link is
// picked (so a closed sheet is gone at once; it has no leaving frame to show).
import { Linking } from 'react-native'
import { WORDS } from '../copy'
import { Button } from '../ui/Button'
import { Dialog } from '../ui/Dialog'
import { Text } from '../ui/Text'

export interface LinkSheetProps {
  url: URL
  onClose: () => void
  /** The line to show when no app takes the URL (`Could not open the link.`); the sheet is closed. */
  onFailed: (line: string) => void
}

export function LinkSheet({ url, onClose, onFailed }: LinkSheetProps): React.JSX.Element {
  const open = (): void => {
    onClose()
    Linking.openURL(url.href).catch(() => {
      // No app took the URL: the sheet is already closed, so the view's Banner says so. The URL is
      // never logged.
      console.warn('[claude-watcher][chat] code=chat_link_open_failed')
      onFailed(WORDS.linkOpenFailed)
    })
  }
  return (
    <Dialog
      visible
      variant="sheet"
      title={url.host}
      onDismiss={onClose}
      actions={
        <>
          <Button variant="text" label={WORDS.cancel} onPress={onClose} />
          <Button label={WORDS.openLink} onPress={open} />
        </>
      }
    >
      <Text variant="bodyMedium" tone="onVar" selectable>
        {url.href}
      </Text>
    </Dialog>
  )
}
