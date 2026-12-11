# Look: claude-watcher phone app (`mobile/`)
Status: approved 2026-12-04 (Jose)
Base: Material 3 (rule book only, no UI kit), drawn with the app's own primitives in `mobile/src/ui/` (spec 2026-11-25 §9)
Changes:
- Color: palette "Geist Mono" (`mobile/src/ui/palette.json`, owner pick 2026-11-26), monochrome; gold Needs you is the only loud colour; `ok` green is a status dot only.
- Tags: coloured pills, one fill, border and text role per tag colour beside gold (owner 2026-12-10; `tagColorRoles`, `contrast.tags.test.ts`); checkbox rows are a filled box with no check glyph (owner 2026-12-10).
- Type: the M3 type scale (`type` in `mobile/src/ui/tokens.ts`), system font size always followed.
- Radius: the M3 shape scale (`shape` in `tokens.ts`); sheets round only their top corners.
- Density: 4 dp grid, 48 dp touch targets with 8 dp between neighbours (`space`, `touch` in `tokens.ts`).
- Motion: lively (owner pick 2026-12-04): spring physics, staggered card entry, haptic feedback; nothing moves under reduced motion. This differs from the desktop's calm motion (`technical-taste.md` §3).
Canvas: design/phone-ui.pen (component library; every phone primitive in `mobile/src/ui/`, light and dark)
Patterns: `.claude/rules/mobile-design.md` (the phone has no `ui-patterns.md`); components: `design/phone-ui.pen`
## App taste notes
- Status is told by shape, colour and word (`StatusMark`): Needs you and Working are open rings that differ by colour; Idle is a ring with a bar; on the list the card border and the word set Needs you apart.
- Pressed and focused states are an M3 state layer (content colour at 10 % over the container).
- Edge-to-edge: content draws under the system bars; the top bar pads the status bar inset.
- The phone's motion is livelier than the desktop's: the owner picked it for the phone on 2026-12-04.
