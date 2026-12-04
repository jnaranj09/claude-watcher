// T18 proof only (throwaway PR, never merged): one untested branch, so the mutation gate goes red.
export function t18Probe(n: number): string {
  if (n > 10) return 'big'
  return 'small'
}
