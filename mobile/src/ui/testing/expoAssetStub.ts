// `expo-asset` for Vitest: the page is always "downloaded" at a fixed file URI.
export const Asset = {
  fromModule: (): { localUri: string; uri: string; downloadAsync: () => Promise<void> } => ({
    localUri: 'file:///terminal.html',
    uri: 'file:///terminal.html',
    downloadAsync: () => Promise.resolve()
  })
}
