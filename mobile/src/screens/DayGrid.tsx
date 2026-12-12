// The filter sheet's day picker (spec 2026-12-10 phone tags, "Day mode"): the desktop Calendar's
// month grid drawn with the phone's own parts (the shared `calendarGrid` maths and words, one
// `DayCell` per day). Monday first; `‹` off 12 months back and `›` off in the current month. Every
// cell is at least 48 dp (`touch.min`), so 7 fill a 360 dp window's tight sheet body exactly; on a
// narrower window the grid scrolls sideways rather than shrink a cell, and on a wider one it is
// centred. `now` comes from the
// caller's clock.
import { useState } from 'react'
import { ScrollView, View } from 'react-native'
import {
  longDayLabel,
  MONTH_NAV_GLYPH,
  MONTH_NAV_LABEL,
  WEEKDAY_SHORT
} from '@shared/copy/filterTerms'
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
import { DayCell } from '../ui/DayCell'
import { space, touch } from '../ui/tokens'

export interface DayGridProps {
  /** The picked day ('YYYY-MM-DD'), or null. */
  value: string | null
  now: number
  onPick(day: string): void
}

const monthIndex = (m: MonthRef): number => m.year * 12 + m.month

export function DayGrid({ value, now, onPick }: DayGridProps): React.JSX.Element {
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
          label={MONTH_NAV_GLYPH.prev}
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
          label={MONTH_NAV_GLYPH.next}
          accessibilityLabel={MONTH_NAV_LABEL.next}
          disabled={!canNext}
          onPress={() => setShown(addMonths(shown, 1))}
        />
      </View>
      {/* Centred when the body is wider than the 7 cells; scrolls sideways when it is narrower. */}
      <ScrollView
        horizontal
        nestedScrollEnabled
        contentContainerStyle={{ flexGrow: 1, justifyContent: 'center' }}
      >
        <View>
          <View style={{ flexDirection: 'row' }} importantForAccessibility="no-hide-descendants">
            {WEEKDAY_SHORT.map((w) => (
              <View key={w} style={{ minWidth: touch.min, alignItems: 'center' }}>
                <Text variant="labelMedium" tone="onVar">
                  {w}
                </Text>
              </View>
            ))}
          </View>
          {monthWeeks(shown).map((week) => (
            <View key={week.find((d) => d !== null) ?? ''} style={{ flexDirection: 'row' }}>
              {week.map((d, j) => {
                if (d === null) return <View key={`pad-${j}`} style={{ minWidth: touch.min }} />
                return (
                  <DayCell
                    key={d}
                    day={Number(d.slice(8))}
                    label={longDayLabel(d)}
                    today={d === today}
                    picked={d === value}
                    disabled={d > today}
                    onPress={() => onPick(d)}
                  />
                )
              })}
            </View>
          ))}
        </View>
      </ScrollView>
    </View>
  )
}
