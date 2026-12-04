// Files from Claude, mockup G (owner pick): the terminal's top-bar Files icon opens this sheet, one
// row per file claude offered in this terminal: its name, then its size and age with `Download`; a
// progress bar with the percent and a ✕ while it runs; `Saved to Downloads` with `Open` after (kept
// once the offer expires and across an app restart or update, so the saved file stays reachable). An expired offer that was never saved
// stays as a greyed row (`Expired after 24 h`) with no button. Nothing opens by itself:
// `Open` hands the file to Android's own chooser. A failed download shows its one line and offers
// `Download` again; an Open the chooser refuses shows `Could not open the file.`. An Open on a file
// since deleted from Downloads opens nothing: the row shows `The file was removed from Downloads.`
// and `Download` again (while the offer is open); the line goes after a few seconds.
import { useState } from 'react'
import { View } from 'react-native'
import { useShallow } from 'zustand/react/shallow'
import type { FileOffer } from '@shared/remote/files'
import { downloadOffer } from '../connection/files'
import { WORDS } from '../copy'
import closePng from '../../assets/icons/close.png'
import { Banner } from '../ui/Banner'
import { Button } from '../ui/Button'
import { Dialog } from '../ui/Dialog'
import { IconButton } from '../ui/IconButton'
import { ProgressBar } from '../ui/ProgressBar'
import { Text } from '../ui/Text'
import { size, space } from '../ui/tokens'
import {
  cancelDownload,
  downloadLine,
  filesNative,
  openSaved,
  sizeText,
  startDownload,
  useOffersStore,
  type Download
} from './offersStore'
import { ageLabel } from './sessionModel'
import { useNow } from './useNow'

export interface FilesSheetProps {
  visible: boolean
  terminalId: string
  onClose: () => void
}

interface RowProps {
  offer: FileOffer
  download: Download | undefined
  now: number
  openFailed: boolean
  onOpen: () => void
}

/** The row's second line, when no bar is drawn. A saved file keeps its saved line after the
 *  offer expires (it is in Downloads). */
function detail(offer: FileOffer, download: Download | undefined, now: number): string {
  if (download?.state === 'saved') return `${WORDS.savedToDownloads} · ${sizeText(offer.size)}`
  if (offer.state === 'expired') return WORDS.expired24h
  return `${sizeText(offer.size)} · ${ageLabel(offer.offeredAt, now)}`
}

function OfferRow({ offer, download, now, openFailed, onOpen }: RowProps): React.JSX.Element {
  // Greyed with no button: expired and never saved. A saved file keeps `Open` after it expires.
  const expired = offer.state === 'expired' && download?.state !== 'saved'
  const failure = downloadLine(download)
  const percent = Math.round((download?.progress ?? 0) * 100)
  // No button on an expired row never saved; ✕ while it runs; Open once saved (also after it
  // expires); Download otherwise (again after a failure).
  const action = expired ? null : download?.state === 'running' ? (
    <IconButton
      icon={closePng}
      label={`${WORDS.cancel}, ${offer.name}`}
      onPress={() => cancelDownload(offer.id)}
    />
  ) : download?.state === 'saved' ? (
    <Button
      label={WORDS.open}
      accessibilityLabel={`${WORDS.open}, ${offer.name}`}
      onPress={onOpen}
    />
  ) : (
    <Button
      label={WORDS.download}
      variant="outlined"
      accessibilityLabel={`${WORDS.download}, ${offer.name}`}
      onPress={() => void startDownload(offer, downloadOffer, filesNative())}
    />
  )

  return (
    <View style={{ gap: space.xs }}>
      <View
        style={{
          minHeight: size.listItemTwo,
          flexDirection: 'row',
          alignItems: 'center',
          gap: space.lg
        }}
      >
        <View style={{ flex: 1, minWidth: 0, gap: space.xs }}>
          <Text variant="bodyLarge" tone={expired ? 'onVar' : 'on'} numberOfLines={1}>
            {offer.name}
          </Text>
          {download?.state === 'running' ? (
            <View style={{ flexDirection: 'row', gap: space.sm, alignItems: 'center' }}>
              <View style={{ flex: 1 }}>
                <ProgressBar value={download.progress} label={`${offer.name}, ${WORDS.download}`} />
              </View>
              <Text variant="labelMedium" tone="onVar">
                {`${percent}%`}
              </Text>
            </View>
          ) : (
            <Text variant="bodySmall" tone="onVar" numberOfLines={1}>
              {detail(offer, download, now)}
            </Text>
          )}
        </View>
        {action}
      </View>
      {failure !== null ? <Banner inset={false} tone="error" lines={[failure]} /> : null}
      {openFailed ? <Banner inset={false} tone="error" lines={[WORDS.fileOpenFailed]} /> : null}
    </View>
  )
}

export function FilesSheet({ visible, terminalId, onClose }: FilesSheetProps): React.JSX.Element {
  const offers = useOffersStore(useShallow((s) => s.forTerminal(terminalId)))
  const downloads = useOffersStore((s) => s.downloads)
  const now = useNow()
  // The offer whose Open the chooser refused, until the next Open or the sheet closes.
  const [openFailed, setOpenFailed] = useState<string | null>(null)

  const close = (): void => {
    setOpenFailed(null)
    onClose()
  }

  return (
    <Dialog visible={visible} variant="sheet" title={WORDS.filesFromClaude} onDismiss={close}>
      {offers.map((offer) => (
        <OfferRow
          key={offer.id}
          offer={offer}
          download={downloads[offer.id]}
          now={now}
          openFailed={openFailed === offer.id}
          onOpen={() => setOpenFailed(openSaved(offer.id, filesNative()) ? null : offer.id)}
        />
      ))}
    </Dialog>
  )
}
