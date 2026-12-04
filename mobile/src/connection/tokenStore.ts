// The device token and the desktop's address, in Keystore-backed storage (`expo-secure-store`;
// spec NFR Security). Never logged, never in a URL.
import * as SecureStore from 'expo-secure-store'
import { z } from 'zod'

const KEY = 'claude-watcher.pairing'
const StoredSchema = z.object({ url: z.string().min(1), token: z.string().min(1) }).strict()
export type StoredPairing = z.infer<typeof StoredSchema>

export async function loadPairing(): Promise<StoredPairing | null> {
  const text = await SecureStore.getItemAsync(KEY)
  if (text === null) return null
  try {
    const parsed = StoredSchema.safeParse(JSON.parse(text))
    return parsed.success ? parsed.data : null
  } catch {
    return null
  }
}

export async function savePairing(pairing: StoredPairing): Promise<void> {
  await SecureStore.setItemAsync(KEY, JSON.stringify(pairing))
}

export async function clearPairing(): Promise<void> {
  await SecureStore.deleteItemAsync(KEY)
}
