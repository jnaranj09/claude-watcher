// `expo-haptics` for Vitest (aliased in vitest.config.mts). Every call is recorded; nothing vibrates.
//
// API:
//   calls               {fn, arg}[]  one entry per call: fn is 'impactAsync' | 'notificationAsync' |
//                       'selectionAsync', arg is the style/type passed (undefined for selection).
//   ImpactFeedbackStyle / NotificationFeedbackType   the same enums the real module exports.
//   reset()             empties `calls` (call it in `beforeEach`).
export const ImpactFeedbackStyle = {
  Light: 'light',
  Medium: 'medium',
  Heavy: 'heavy',
  Soft: 'soft',
  Rigid: 'rigid'
} as const

export const NotificationFeedbackType = {
  Success: 'success',
  Warning: 'warning',
  Error: 'error'
} as const

export const calls: { fn: string; arg: unknown }[] = []

export function impactAsync(style?: string): Promise<void> {
  calls.push({ fn: 'impactAsync', arg: style })
  return Promise.resolve()
}

export function notificationAsync(type?: string): Promise<void> {
  calls.push({ fn: 'notificationAsync', arg: type })
  return Promise.resolve()
}

export function selectionAsync(): Promise<void> {
  calls.push({ fn: 'selectionAsync', arg: undefined })
  return Promise.resolve()
}

export function reset(): void {
  calls.length = 0
}
