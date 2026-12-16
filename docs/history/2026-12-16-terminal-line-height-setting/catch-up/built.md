# Terminal line height setting

A new **Terminal line height** slider in Settings, under Terminal, right after the font size.
It goes from 1.0 (xterm's default, today's look) to 2.0, in steps of 0.1. The readout shows the value, like `1.6×`.

![Settings, Terminal: the new line height slider at 1.6](lh-settings-1.6.png)

## How a change flows

```mermaid
flowchart LR
  A[Slider moves] --> B[settings:set patch]
  B --> C[main validates, saves terminalLineHeight]
  C --> D[settings store updates]
  D --> E[every open terminal: options.lineHeight + re-fit]
  E --> F[pty resized, claude redraws]
```

- The terminal and its pty are never recreated. The same path as the font size.
- An old settings file without the field loads with 1.0. No data is lost, and the settings version stays 1.
- A value outside 1.0 to 2.0 fails closed, like the font size.

## Seen in the real app (drive profile)

Before, at 1.0:

![A session terminal at line height 1.0](lh-terminal-1.0.png)

After moving the slider to 1.6, the same terminal, live:

![The same terminal at line height 1.6](lh-terminal-1.6.png)

- Probes: the same value twice, the max (2.0×) and the min (1.0×) all held. The file on disk had 1.6.

## Checks

- `npm run gate:ci`: GREEN (typecheck, lint, 9267 tests, CRAP, flow docs, metrics, build).
- New tests: the schema (default, old file, range ends, fail closed, patch), the Settings row (label, range, order, save, readout), the live apply (two open terminals change, re-fit, no new pty).
- Fault check: removing the live apply line turns a test red.
- Not run: `gate:ci -- --all` (mutation, security, mobile) and `smoke`. This change touches no node-pty, preload or packaging.

## Test edits you accepted

One line each (`terminalLineHeight: 1`) in `settingsBridge.ts`, `settings.test.ts`, `settingsStore.test.ts`, `settings.test.ts` (schema) and `settingsIpc.test.ts`.
