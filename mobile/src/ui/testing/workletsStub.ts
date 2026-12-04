// `react-native-worklets` for Vitest (aliased in vitest.config.mts). No UI thread: everything runs
// on the one JS thread, at once.
//
// API:
//   scheduleOnRN(fn, ...args)  calls fn(...args) now (the real one queues it on the React Native
//                              thread from a worklet) and counts the call in `scheduled`.
//   scheduled                  { count }: how many hops to the React Native thread were made.
//   reset()                    sets `scheduled.count` back to 0.
export const scheduled = { count: 0 }

export function scheduleOnRN<A extends unknown[], R>(fn: (...args: A) => R, ...args: A): void {
  scheduled.count += 1
  fn(...args)
}

export function reset(): void {
  scheduled.count = 0
}
