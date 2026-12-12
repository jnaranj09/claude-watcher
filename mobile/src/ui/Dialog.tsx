// A modal: `dialog` (centred) or `sheet` (from the bottom, over the list). The system back gesture
// closes it (`onRequestClose`, the plain Android back; predictive back stays off,
// `.claude/rules/mobile-design.md`); the scrim does too. Actions are `Button`s the screen passes in.
//
// Motion (phone-motion D5, D9) plays inside the `Modal` (its own `animationType` is `none`): a sheet
// slides up from below the screen (`motion.springSettle`), a dialog scales `motion.dialogFromScale` → 1 and fades in
// (`motion.spring`), the scrim fades in over `motion.exit`. On close the panel slides down (sheet)
// or fades and scales to `motion.dialogLeaveScale` (dialog) and the scrim fades out, all over `motion.exit`; then the
// `Modal` unmounts. One phase value drives it (`DialogPhase`); a leaving panel shows the payload it
// had when it closed (a caller may empty its props on close: `SessionActions` renders
// `<Dialog visible={false} title="" />`), takes no touches, is hidden from TalkBack, and back or the
// scrim do nothing more.
// Under reduced motion a close unmounts at once.
import {
  useCallback,
  useEffect,
  useRef,
  useState,
  type ComponentRef,
  type ReactNode,
  type Ref
} from 'react'
import {
  AccessibilityInfo,
  findNodeHandle,
  KeyboardAvoidingView,
  Modal,
  Pressable,
  ScrollView,
  View,
  type Text as NativeText,
  useWindowDimensions
} from 'react-native'
import Animated, {
  Easing,
  useAnimatedStyle,
  useReducedMotion,
  useSharedValue,
  withSpring,
  withTiming
} from 'react-native-reanimated'
import { scheduleOnRN } from 'react-native-worklets'
import { Text } from './Text'
import { useColors } from './theme'
import { motion, shape, size, space } from './tokens'

export interface DialogProps {
  visible: boolean
  title: string
  onDismiss: () => void
  variant?: 'dialog' | 'sheet'
  children?: ReactNode
  actions?: ReactNode
  /** A fixed line under the title, outside the scroll, a polite live region (the filter count). */
  subtitle?: string
  /** A 1 dp `outlineVar` line above the actions. */
  dividedActions?: boolean
  /** Android back calls this instead of `onDismiss` (a mode returns to its menu); the scrim still dismisses. */
  onBack?: () => void
  /** The body's side padding: `space.xxl` (default) or `space.md` (a 7 x 48 dp day grid fits 360 dp). */
  inset?: 'default' | 'tight'
  /** TalkBack focus goes to the subtitle once the panel shows with this on (a mode opened). */
  focusSubtitle?: boolean
  /** A handle to the body's scroll, for a caller that puts it back where it was (a mode's return). */
  bodyRef?: Ref<ComponentRef<typeof ScrollView>>
  /** The body's scroll offset as it moves. */
  onBodyScroll?: (y: number) => void
  /** The body's content height when it changes (a hidden part shown again has been laid out). */
  onBodyContentSize?: (height: number) => void
}

type Variant = 'dialog' | 'sheet'

interface DialogPayload {
  title: string
  children: ReactNode
  actions: ReactNode
  variant: Variant
  subtitle: string | undefined
  dividedActions: boolean
  inset: 'default' | 'tight'
}

/** The spec's Dialog table: `hidden` has no Modal; every other phase holds what the panel shows. */
type DialogPhase =
  | { phase: 'hidden' }
  | { phase: 'entering' | 'shown' | 'leaving'; payload: DialogPayload }

const HIDDEN: DialogPhase = { phase: 'hidden' }

const leaveTiming = { duration: motion.exit, easing: Easing.in(Easing.ease) }

function samePayload(a: DialogPayload, b: DialogPayload): boolean {
  return (
    a.title === b.title &&
    a.children === b.children &&
    a.actions === b.actions &&
    a.variant === b.variant &&
    a.subtitle === b.subtitle &&
    a.dividedActions === b.dividedActions &&
    a.inset === b.inset
  )
}

/** The table's rows for a prop change (`visible` and the payload); the animation ends are
 *  `enterDone` / `exitDone` in the component. Returns `current` when nothing changes. */
function nextPhase(
  current: DialogPhase,
  visible: boolean,
  props: DialogPayload,
  reduced: boolean
): DialogPhase {
  if (current.phase === 'hidden') return visible ? { phase: 'entering', payload: props } : current
  if (visible) {
    // Leaving + visible true → Entering with the new payload; Entering/Shown store new props.
    if (current.phase === 'leaving') return { phase: 'entering', payload: props }
    return samePayload(current.payload, props) ? current : { phase: current.phase, payload: props }
  }
  if (reduced) return HIDDEN
  // Leaving keeps the payload it closed with, whatever the props say now.
  return current.phase === 'leaving' ? current : { phase: 'leaving', payload: current.payload }
}

export function Dialog({
  visible,
  title,
  onDismiss,
  variant = 'dialog',
  children,
  actions,
  subtitle,
  dividedActions = false,
  onBack,
  inset = 'default',
  focusSubtitle = false,
  bodyRef,
  onBodyScroll,
  onBodyContentSize
}: DialogProps): React.JSX.Element {
  const c = useColors()
  const reduced = useReducedMotion()
  const { height } = useWindowDimensions()
  const props: DialogPayload = {
    title,
    children,
    actions,
    variant,
    subtitle,
    dividedActions,
    inset
  }
  const [state, setState] = useState<DialogPhase>(() => nextPhase(HIDDEN, visible, props, reduced))
  const next = nextPhase(state, visible, props, reduced)
  if (next !== state) setState(next)

  // A mode that opens (`focusSubtitle`) moves TalkBack to the subtitle once the panel is up.
  const subtitleRef = useRef<ComponentRef<typeof NativeText>>(null)
  const panelUp = next.phase === 'entering' || next.phase === 'shown'
  useEffect(() => {
    if (!focusSubtitle || !panelUp) return
    const handle = findNodeHandle(subtitleRef.current)
    if (handle !== null && handle !== undefined) AccessibilityInfo.setAccessibilityFocus(handle)
  }, [focusSubtitle, panelUp])

  // Each enter or exit gets a number; an animation end only acts if it is still the latest, so the
  // end of an exit that a reopen replaced never hides the new one.
  const run = useRef(0)
  const enterDone = useCallback((id: number) => {
    if (id !== run.current) return
    setState((s) => (s.phase === 'entering' ? { phase: 'shown', payload: s.payload } : s))
  }, [])
  const exitDone = useCallback((id: number) => {
    if (id !== run.current) return
    setState((s) => (s.phase === 'leaving' ? HIDDEN : s))
  }, [])

  const offset = useSharedValue(height)
  const scale = useSharedValue<number>(motion.dialogFromScale)
  const opacity = useSharedValue(0)
  const scrim = useSharedValue(0)

  const phase = next.phase
  const shownVariant = next.phase === 'hidden' ? variant : next.payload.variant
  useEffect(() => {
    if (phase === 'hidden') {
      // The next enter starts from off screen / small and clear.
      offset.value = height
      scale.value = motion.dialogFromScale
      opacity.value = 0
      scrim.value = 0
      return
    }
    if (phase === 'shown') return
    run.current += 1
    const id = run.current
    if (phase === 'entering') {
      scrim.value = withTiming(1, { duration: motion.exit })
      const onEnd = (finished?: boolean): void => {
        if (finished === true) scheduleOnRN(enterDone, id)
      }
      if (shownVariant === 'sheet') {
        offset.value = withSpring(0, motion.springSettle, onEnd)
      } else {
        offset.value = 0
        opacity.value = withSpring(1, motion.spring)
        scale.value = withSpring(1, motion.spring, onEnd)
      }
      return
    }
    scrim.value = withTiming(0, leaveTiming)
    const onEnd = (finished?: boolean): void => {
      if (finished === true) scheduleOnRN(exitDone, id)
    }
    if (shownVariant === 'sheet') {
      offset.value = withTiming(height, leaveTiming, onEnd)
    } else {
      opacity.value = withTiming(0, leaveTiming)
      scale.value = withTiming(motion.dialogLeaveScale, leaveTiming, onEnd)
    }
  }, [phase, shownVariant, height, offset, scale, opacity, scrim, enterDone, exitDone])

  const sheet = shownVariant === 'sheet'
  // One animated style per variant, neither reading a React value. Reanimated gives a view's first
  // frame the style the hook was FIRST given and later only writes the keys the style returns: one
  // style that branched on `sheet` kept the dialog's `opacity: 0` on a sheet that first rendered as
  // a hidden dialog (`SessionActions`), so the More actions sheet never showed. The panel is keyed
  // by variant, so a variant change mounts a fresh view with nothing left from the other style.
  const sheetMotion = useAnimatedStyle(() => ({ transform: [{ translateY: offset.value }] }))
  const dialogMotion = useAnimatedStyle(() => ({
    opacity: opacity.value,
    transform: [{ scale: scale.value }]
  }))
  const panelMotion = sheet ? sheetMotion : dialogMotion
  const scrimMotion = useAnimatedStyle(() => ({ opacity: scrim.value }))

  const leaving = next.phase === 'leaving'
  const touches = leaving ? 'none' : 'auto'
  // Back and the scrim close it once; while it leaves they do nothing more.
  const dismiss = (): void => {
    if (!leaving) onDismiss()
  }
  // `onBack` is read live (like `onDismiss`), never part of the payload: a new function each render
  // would look like a payload change.
  const back = (): void => {
    if (leaving) return
    if (onBack !== undefined) onBack()
    else onDismiss()
  }
  const payload = next.phase === 'hidden' ? props : next.payload
  return (
    <Modal
      visible={next.phase !== 'hidden'}
      transparent
      animationType="none"
      statusBarTranslucent
      navigationBarTranslucent
      onRequestClose={back}
    >
      <KeyboardAvoidingView
        behavior="padding"
        style={{ flex: 1, justifyContent: sheet ? 'flex-end' : 'center' }}
      >
        {/* The scrim: a second way out of the modal; TalkBack uses the back gesture instead. */}
        <Animated.View
          pointerEvents={touches}
          style={[
            {
              position: 'absolute',
              top: 0,
              bottom: 0,
              left: 0,
              right: 0,
              backgroundColor: c.scrim
            },
            scrimMotion
          ]}
        >
          <Pressable
            importantForAccessibility="no"
            accessible={false}
            onPress={dismiss}
            style={{ flex: 1 }}
          />
        </Animated.View>
        <Animated.View
          key={shownVariant}
          // While it leaves, TalkBack loses the panel too: `pointerEvents` alone may not stop a
          // TalkBack double-tap, which could press a leaving Archive.
          accessibilityViewIsModal={!leaving}
          importantForAccessibility={leaving ? 'no-hide-descendants' : 'auto'}
          accessibilityLabel={payload.title}
          pointerEvents={touches}
          style={[
            {
              backgroundColor: sheet ? c.surfLo : c.surfHi,
              borderTopLeftRadius: shape.xl,
              borderTopRightRadius: shape.xl,
              borderBottomLeftRadius: sheet ? 0 : shape.xl,
              borderBottomRightRadius: sheet ? 0 : shape.xl,
              marginHorizontal: sheet ? 0 : space.xxl,
              maxHeight: '90%',
              padding: space.xxl,
              gap: space.lg
            },
            panelMotion
          ]}
        >
          {sheet ? (
            <View
              style={{
                alignSelf: 'center',
                width: size.handle,
                height: size.handleHeight,
                borderRadius: shape.full,
                backgroundColor: c.outline
              }}
            />
          ) : null}
          <Text variant="titleLarge" accessibilityRole="header">
            {payload.title}
          </Text>
          {payload.subtitle !== undefined ? (
            <Text
              ref={subtitleRef}
              testID="dialog-subtitle"
              variant="bodyMedium"
              tone="onVar"
              accessibilityLiveRegion="polite"
            >
              {payload.subtitle}
            </Text>
          ) : null}
          {/* The ScrollView clips its children. A field's width is a fractional px count, and
              Android rounding cut the last column of its right border. The inset (cancelled by
              the negative margin, so content still lines up with the title) keeps the border
              and its 2 dp error/focus outline inside the clip. */}
          <ScrollView
            ref={bodyRef}
            testID="dialog-body"
            keyboardShouldPersistTaps="handled"
            scrollEventThrottle={16}
            onScroll={(e) => onBodyScroll?.(e.nativeEvent.contentOffset.y)}
            onContentSizeChange={(_w, h) => onBodyContentSize?.(h)}
            style={{
              flexGrow: 0,
              marginHorizontal: payload.inset === 'tight' ? -space.xxl : -size.outlineFocus
            }}
            contentContainerStyle={{
              gap: space.md,
              paddingHorizontal: payload.inset === 'tight' ? space.md : size.outlineFocus
            }}
          >
            {payload.children}
          </ScrollView>
          {payload.actions !== undefined && payload.dividedActions ? (
            <View
              testID="dialog-divider"
              style={{ height: size.hairline, backgroundColor: c.outlineVar }}
            />
          ) : null}
          {payload.actions !== undefined ? (
            <View style={{ flexDirection: 'row', justifyContent: 'flex-end', gap: space.sm }}>
              {payload.actions}
            </View>
          ) : null}
        </Animated.View>
      </KeyboardAvoidingView>
    </Modal>
  )
}
