// A tag pill in its own colour (`tagColors.ts` roles; no box around it, owner pick 2026-12-10) and
// the one-line row of them a session row or card draws in its `footer`. Sizes are minimums
// (`minHeight`): a pill grows with the system font size.
//
// `TagChipRow` is decorative for TalkBack (`no-hide-descendants`): the row's own label carries the
// tags (`tagsA11ySuffix`). It keeps one line: it measures its width and each pill's, and the pills
// that do not fit become `+N`. The first pill always stays: when even it does not fit, it shrinks
// and its name ends in an ellipsis. Before the first measure it draws every pill.
import { useState, type ComponentRef, type Ref } from 'react'
import { Pressable, View, type LayoutChangeEvent } from 'react-native'
import { removeTagFilterLabel } from '@shared/copy/filterTerms'
import type { Tag } from '@shared/schemas/tag'
import { Text } from './Text'
import { tagColorRoles } from './tagColors'
import { useColors } from './theme'
import { control, shape, size, space, touch } from './tokens'

/** `''` without tags, else `, tags: a, b`: the tags part of a row's or card's TalkBack name. */
export function tagsA11ySuffix(tags: Pick<Tag, 'name'>[]): string {
  return tags.length === 0 ? '' : `, tags: ${tags.map((t) => t.name).join(', ')}`
}

export interface TagChipProps {
  tag: Pick<Tag, 'name' | 'color'>
  /** Makes it removable: a trailing × in a 48 dp touch row (the active filter row). */
  onRemove?: () => void
  /** The × button's TalkBack name; default `removeTagFilterLabel` (`Remove the <name> tag filter`). */
  removeLabel?: string
  /** A handle to the removable chip, for a screen that moves TalkBack focus to it. */
  focusRef?: Ref<ComponentRef<typeof Pressable>>
}

export function TagChip({ tag, onRemove, removeLabel, focusRef }: TagChipProps): React.JSX.Element {
  const c = useColors()
  const roles = tagColorRoles(tag.color)
  const removable = onRemove !== undefined
  const pill = (
    <View
      style={{
        minHeight: removable ? control.chipHeight : size.badge + space.xs,
        flexDirection: 'row',
        alignItems: 'center',
        gap: space.xs,
        // As wide as its name, also in a column that stretches its children (a check row).
        alignSelf: 'flex-start',
        maxWidth: '100%',
        paddingHorizontal: space.sm,
        borderRadius: shape.full,
        borderWidth: size.hairline,
        borderColor: c[roles.border],
        backgroundColor: c[roles.fill]
      }}
    >
      <View style={{ flexShrink: 1 }}>
        <Text variant="labelMedium" tone={roles.text} numberOfLines={1}>
          {tag.name}
        </Text>
      </View>
      {removable ? (
        <Text variant="labelMedium" tone={roles.text}>
          ×
        </Text>
      ) : null}
    </View>
  )
  if (!removable) return pill
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={removeLabel ?? removeTagFilterLabel(tag.name)}
      onPress={onRemove}
      ref={focusRef}
      style={{
        minHeight: touch.min,
        minWidth: touch.min,
        maxWidth: '100%',
        justifyContent: 'center'
      }}
    >
      {pill}
    </Pressable>
  )
}

/** Room kept for the `+N` text while it is still unmeasured. */
const MORE_RESERVE = size.icon + space.sm

export function TagChipRow({
  tags
}: {
  tags: Pick<Tag, 'id' | 'name' | 'color'>[]
}): React.JSX.Element | null {
  const [width, setWidth] = useState<number | null>(null)
  const [widths, setWidths] = useState<Record<string, number>>({})
  if (tags.length === 0) return null

  // How many pills fit: all of them when they fit with no `+N`, else as many as fit beside it.
  let shown = tags.length
  const known = tags.every((t) => widths[t.id] !== undefined)
  if (width !== null && known) {
    const total = (n: number): number =>
      tags.slice(0, n).reduce((sum, t, i) => sum + (widths[t.id] ?? 0) + (i > 0 ? space.xs : 0), 0)
    if (total(tags.length) > width) {
      shown = tags.length
      while (shown > 0 && total(shown) + space.xs + MORE_RESERVE > width) shown -= 1
    }
  }
  // A first pill wider than the row stays, cut to fit, rather than leave a bare `+N`.
  const squeeze = shown === 0
  if (squeeze) shown = 1
  const hidden = tags.length - shown

  return (
    <View
      testID="tag-chip-row"
      importantForAccessibility="no-hide-descendants"
      onLayout={(e: LayoutChangeEvent) => setWidth(e.nativeEvent.layout.width)}
      style={{ flexDirection: 'row', alignItems: 'center', gap: space.xs, overflow: 'hidden' }}
    >
      {tags.slice(0, shown).map((t, i) => (
        <View
          key={t.id}
          testID={`tag-chip-slot-${i}`}
          onLayout={(e: LayoutChangeEvent) => {
            // A cut pill reports the room it was given, not its name's width: keep the natural one.
            if (squeeze) return
            const w = e.nativeEvent.layout.width
            setWidths((prev) => (prev[t.id] === w ? prev : { ...prev, [t.id]: w }))
          }}
          style={squeeze ? { flexShrink: 1, minWidth: 0 } : { flexShrink: 0 }}
        >
          <TagChip tag={t} />
        </View>
      ))}
      {hidden > 0 ? <Text variant="labelMedium" tone="onVar">{`+${hidden}`}</Text> : null}
    </View>
  )
}
