// `react-native-webview` for Vitest: a host element that keeps its props, and records every
// `injectJavaScript` call. The page is not run.
import { createElement, useImperativeHandle, type ReactElement, type Ref } from 'react'

export const injected: string[] = []

export function WebView(
  props: { ref?: Ref<{ injectJavaScript(script: string): void }> } & Record<string, unknown>
): ReactElement {
  const { ref, ...rest } = props
  useImperativeHandle(ref, () => ({
    injectJavaScript: (script: string) => void injected.push(script)
  }))
  return createElement('WebView', rest)
}
