// The filter sheet's day picker (spec 2026-12-10 phone tags, "Day mode"): the desktop Calendar's
// month grid drawn with the phone's own parts (the shared `calendarGrid` maths and words). Monday
// first; today outlined; the pick filled; future days at `stateLayer.disabled` and disabled; `‹` off
// 12 months back and `›` off in the current month. Every cell is 48 dp (`touch.min`), so 7 fill a
// 360 dp window's tight sheet body exactly; on a narrower window the grid scrolls sideways rather
// than shrink a cell (the one exception to the 8 dp gap rule). `now` comes from the caller's clock.
import { useState } from 'react'
import { Pressable, ScrollView, View } from 'react-native'
import { longDayLabel, MONTH_NAV_LABEL, WEEKDAY_SHORT } from '@shared/copy/filterTerms'
import {
  addMonths,
  CALENDAR_BACK_MONTHS,
  monthOf,
  monthTitle,
  monthWeeks,
  type MonthRef
} from '@shared/filters/calendarGrid'
import { dayKey } from '@shared/filters/sessionFilters'
import { Button } from '../ui/Button'
import { Text } from '../ui/Text'
import { useColors, withAlpha } from '../ui/theme'
import { shape, size, space, stateLayer, touch } from '../ui/tokens'

export interface DayGridProps {
  /** The picked day ('YYYY-MM-DD'), or null. */
  value: string | null
  now: number
  onPick(day: string): void
}

const monthIndex = (m: MonthRef): number => m.year * 12 + m.month

export function DayGrid({ value, now, onPick }: DayGridProps): React.JSX.Element {
  const c = useColors()
  const today = dayKey(now)
  const thisMonth = monthOf(today)
  const oldest = addMonths(thisMonth, -CALENDAR_BACK_MONTHS)
  const [shown, setShown] = useState<MonthRef>(() => monthOf(value ?? today))
  const canPrev = monthIndex(shown) > monthIndex(oldest)
  const canNext = monthIndex(shown) < monthIndex(thisMonth)

  return (
    <View style={{ gap: space.sm }}>
      <View style={{ flexDirection: 'row', alignItems: 'center' }}>
        <Button
          variant="text"
          label="‹"
          accessibilityLabel={MONTH_NAV_LABEL.prev}
          disabled={!canPrev}
          onPress={() => setShown(addMonths(shown, -1))}
        />
        <View style={{ flex: 1, alignItems: 'center' }}>
          <Text variant="titleSmall" accessibilityLiveRegion="polite">
            {monthTitle(shown)}
          </Text>
        </View>
        <Button
          variant="text"
          label="›"
          accessibilityLabel={MONTH_NAV_LABEL.next}
          disabled={!canNext}
          onPress={() => setShown(addMonths(shown, 1))}
        />
      </View>
      <ScrollView horizontal nestedScrollEnabled>
        <View>
          <View style={{ flexDirection: 'row' }} importantForAccessibility="no-hide-descendants">
            {WEEKDAY_SHORT.map((w) => (
              <View key={w} style={{ width: touch.min, alignItems: 'center' }}>
                <Text variant="labelMedium" tone="onVar">
                  {w}
                </Text>
              </View>
            ))}
          </View>
          {monthWeeks(shown).map((week) => (
            <View key={week.find((d) => d !== null) ?? ''} style={{ flexDirection: 'row' }}>
              {week.map((d, j) => {
                if (d === null) return <View key={`pad-${j}`} style={{ width: touch.min }} />
                const future = d > today
                const picked = d === value
                return (
                  <Pressable
                    key={d}
                    accessibilityRole="button"
                    accessibilityLabel={longDayLabel(d)}
                    accessibilityState={{ disabled: future, selected: picked }}
                    disabled={future}
                    onPress={() => onPick(d)}
                    style={({ pressed }) => ({
                      width: touch.min,
                      height: touch.min,
                      alignItems: 'center',
                      justifyContent: 'center',
                      borderRadius: shape.full,
                      borderWidth: d === today ? size.hairline : 0,
                      borderColor: c.on,
                      backgroundColor: picked
                        ? c.on
                        : pressed
                          ? withAlpha(c.on, stateLayer.pressed)
                          : 'transparent',
                      opacity: future ? stateLayer.disabled : 1
                    })}
                  >
                    <Text variant="bodyLarge" tone={picked ? 'bg' : 'on'}>
                      {Number(d.slice(8))}
                    </Text>
                  </Pressable>
                )
              })}
            </View>
          ))}
        </View>
      </ScrollView>
    </View>
  )
}
