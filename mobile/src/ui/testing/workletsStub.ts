// `react-native-worklets` for Vitest (aliased in vitest.config.mts). No UI thread: everything runs
// on the one JS thread, at once.
//
// API:
//   scheduleOnRN(fn, ...args)  calls fn(...args) now (the real one queues it on the React Native
//                              thread from a worklet).
//   reset()                    nothing to clear; kept so every stub has one.
export function scheduleOnRN<A extends unknown[], R>(fn: (...args: A) => R, ...args: A): void {
  fn(...args)
}

export function reset(): void {
  // Nothing module-level to clear.
}
