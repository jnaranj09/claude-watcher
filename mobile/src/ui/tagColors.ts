// A tag colour name -> its three phone roles in `palette.json` (`tag<Name>{Fill,Border,Text}`).
// `contrast.tags.test.ts` pins that every `TAG_COLORS` name has all three, in both sets.
import type { TagColor } from '@shared/schemas/tag'
import type { ColorRoles } from './tokens'

export function tagColorRoles(color: TagColor): {
  fill: keyof ColorRoles
  border: keyof ColorRoles
  text: keyof ColorRoles
} {
  const name = `${color.charAt(0).toUpperCase()}${color.slice(1)}`
  return {
    fill: `tag${name}Fill` as keyof ColorRoles,
    border: `tag${name}Border` as keyof ColorRoles,
    text: `tag${name}Text` as keyof ColorRoles
  }
}
