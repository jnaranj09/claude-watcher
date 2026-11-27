// Copy, shown while terminal text is selected (a long-press in the page, `terminal-select.js`). It
// floats over the bottom of the terminal: a strip in the layout would resize the page, and xterm
// clears its selection on every resize. A copy says `Copied` for a moment, then the button and the
// selection go (`onDone`); a failed copy shows the failure line and keeps both.
import * as Clipboard from 'expo-clipboard'
import { useEffect, useState } from 'react'
import { View } from 'react-native'
import { WORDS } from '../copy'
import { useAction } from '../screens/useAction'
import { Banner } from '../ui/Banner'
import { Button } from '../ui/Button'
import { space } from '../ui/tokens'

/** How long `Copied` stays before the strip goes. */
export const COPIED_MS = 1200

export interface CopyStripProps {
  text: string
  /** The text was copied and `Copied` was shown: clear the selection. */
  onDone: () => void
}

export function CopyStrip({ text, onDone }: CopyStripProps): React.JSX.Element {
  const copy = useAction()
  const [copied, setCopied] = useState(false)

  useEffect(() => {
    if (!copied) return
    const timer = setTimeout(onDone, COPIED_MS)
    return () => clearTimeout(timer)
  }, [copied, onDone])

  return (
    <View
      style={{
        position: 'absolute',
        left: 0,
        right: 0,
        bottom: 0,
        alignItems: 'flex-end',
        padding: space.sm,
        gap: space.sm
      }}
    >
      {copy.failed ? <Banner tone="error" lines={[WORDS.actionFailed]} /> : null}
      <Button
        label={copied ? WORDS.copied : WORDS.copy}
        busy={copy.busy}
        disabled={copied}
        onPress={() =>
          void copy.run(async () => {
            if (!(await Clipboard.setStringAsync(text))) throw new Error('copy_refused')
            setCopied(true)
          })
        }
        testID="copy-selection"
      />
    </View>
  )
}
