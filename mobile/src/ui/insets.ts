// Edge-to-edge (spec §9): content draws under the system bars, and the app pads them by these
// insets. One place reads them, so tests need not load the native safe-area module.
export { SafeAreaProvider, useSafeAreaInsets } from 'react-native-safe-area-context'
