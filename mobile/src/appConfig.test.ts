// `app.json` keeps predictive back off (`.claude/rules/mobile-design.md`, "Back is the plain Android
// back"). With it on, Android 13 to 15 never calls `onBackPressed` and React Native 0.88 adds its own
// back callback only on API 36, so `useBack` never ran and back left the app; no other test sees it.
import { readFileSync } from 'node:fs'
import { fileURLToPath } from 'node:url'
import { describe, expect, it } from 'vitest'

const APP_JSON = fileURLToPath(new URL('../app.json', import.meta.url))

describe('app.json', () => {
  it('keeps predictive back off, so the back button reaches useBack on Android 13 to 15', () => {
    const config: unknown = JSON.parse(readFileSync(APP_JSON, 'utf8'))
    expect(config).toMatchObject({ expo: { android: { predictiveBackGestureEnabled: false } } })
  })
})
