// Attach, mockup B (owner pick): the terminal's top-bar Attach opens this source sheet. A row of
// recent photos (tap to select, then `Attach <n>`), then `All photos`, `Camera` and `Files`. The
// recent row shows only when the photo permission is ALREADY granted: opening the sheet never asks
// for the whole library (the system photo picker behind `All photos` needs no permission). Every
// picker hands back `file://` copies the upload can read. A picker that throws (or a refused
// camera) shows the one upload failure line; a cancelled picker does nothing.
import * as DocumentPicker from 'expo-document-picker'
import * as ImagePicker from 'expo-image-picker'
import * as MediaLibrary from 'expo-media-library/legacy'
import { useEffect, useState } from 'react'
import { ScrollView } from 'react-native'
import { WORDS } from '../copy'
import cameraPng from '../../assets/icons/camera.png'
import filePng from '../../assets/icons/file.png'
import photosPng from '../../assets/icons/photos.png'
import { Banner } from '../ui/Banner'
import { Button } from '../ui/Button'
import { Dialog } from '../ui/Dialog'
import { ListItem } from '../ui/ListItem'
import { PhotoTile } from '../ui/PhotoTile'
import { space } from '../ui/tokens'
import type { PickedFile } from './composeModel'
import { useAction } from './useAction'

/** How many recent photos the row offers. */
const RECENT_COUNT = 12

export interface AttachSheetProps {
  visible: boolean
  onClose: () => void
  /** The files to upload to this terminal, in pick order. */
  onPick: (files: PickedFile[]) => void
}

interface RecentPhoto {
  id: string
  uri: string
  name: string
}

/** The last path segment of a URI: a file name when the picker gave none. */
function baseName(uri: string): string {
  const tail = uri.split('/').pop() ?? ''
  try {
    return decodeURIComponent(tail)
  } catch {
    return tail
  }
}

function fromImages(result: ImagePicker.ImagePickerResult): PickedFile[] {
  if (result.canceled) return []
  return result.assets.map((a) => ({
    uri: a.uri,
    name: a.fileName ?? baseName(a.uri),
    size: a.fileSize ?? null
  }))
}

async function loadRecent(): Promise<RecentPhoto[]> {
  const permission = await MediaLibrary.getPermissionsAsync(false, ['photo'])
  if (!permission.granted) return []
  const page = await MediaLibrary.getAssetsAsync({
    first: RECENT_COUNT,
    mediaType: 'photo',
    sortBy: [['creationTime', false]]
  })
  return page.assets.map((a) => ({ id: a.id, uri: a.uri, name: a.filename }))
}

export function AttachSheet({ visible, onClose, onPick }: AttachSheetProps): React.JSX.Element {
  const pick = useAction()
  const [recent, setRecent] = useState<RecentPhoto[]>([])
  const [selected, setSelected] = useState<string[]>([])

  useEffect(() => {
    if (!visible) return
    let live = true
    // No permission, or no answer from the library: the row is simply not there.
    void loadRecent()
      .catch((): RecentPhoto[] => [])
      .then((found) => {
        if (live) setRecent(found)
      })
    return () => {
      live = false
    }
  }, [visible])

  const close = (): void => {
    setSelected([])
    pick.clear()
    onClose()
  }
  const hand = (files: PickedFile[]): void => {
    if (files.length === 0) return
    onPick(files)
    close()
  }
  const from = (source: () => Promise<PickedFile[]>): void => {
    void pick.run(async () => hand(await source()))
  }
  const toggle = (id: string): void =>
    setSelected((s) => (s.includes(id) ? s.filter((x) => x !== id) : [...s, id]))

  return (
    <Dialog
      visible={visible}
      variant="sheet"
      title={WORDS.attach}
      onDismiss={close}
      actions={
        selected.length > 0 ? (
          <Button
            label={WORDS.attachCount(selected.length)}
            onPress={() =>
              hand(
                selected.flatMap((id) => {
                  const photo = recent.find((p) => p.id === id)
                  return photo === undefined
                    ? []
                    : [{ uri: photo.uri, name: photo.name, size: null }]
                })
              )
            }
          />
        ) : undefined
      }
    >
      {pick.failed ? <Banner inset={false} tone="error" lines={[WORDS.uploadFailed]} /> : null}
      {recent.length > 0 ? (
        <ScrollView
          horizontal
          showsHorizontalScrollIndicator={false}
          contentContainerStyle={{ gap: space.sm }}
        >
          {recent.map((p) => (
            <PhotoTile
              key={p.id}
              uri={p.uri}
              label={p.name}
              selected={selected.includes(p.id)}
              onPress={() => toggle(p.id)}
            />
          ))}
        </ScrollView>
      ) : null}
      <ListItem
        title={WORDS.allPhotos}
        icon={photosPng}
        onPress={() =>
          from(async () =>
            fromImages(
              await ImagePicker.launchImageLibraryAsync({
                mediaTypes: ['images'],
                allowsMultipleSelection: true
              })
            )
          )
        }
      />
      <ListItem
        title={WORDS.camera}
        icon={cameraPng}
        onPress={() =>
          from(async () => {
            const permission = await ImagePicker.requestCameraPermissionsAsync()
            if (!permission.granted) throw new Error('camera_denied')
            return fromImages(await ImagePicker.launchCameraAsync())
          })
        }
      />
      <ListItem
        title={WORDS.files}
        icon={filePng}
        onPress={() =>
          from(async () => {
            const result = await DocumentPicker.getDocumentAsync({
              copyToCacheDirectory: true,
              multiple: true
            })
            return result.canceled
              ? []
              : result.assets.map((a) => ({ uri: a.uri, name: a.name, size: a.size ?? null }))
          })
        }
      />
    </Dialog>
  )
}
