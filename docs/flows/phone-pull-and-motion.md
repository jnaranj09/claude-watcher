---
flow: phone-pull-and-motion
covers:
  - mobile/src/ui/PullScroll.tsx
  - mobile/src/screens/pullModel.ts
  - mobile/src/ui/PullIndicator.tsx
  - mobile/src/ui/haptics.ts
  - mobile/src/screens/listItems.ts
  - mobile/src/ui/pressScale.ts
  - mobile/src/screens/transition.ts
---

# Phone: pull to refresh, and the list's motion

A pull on the session list (or Past sessions) runs one `PullScroll`. The pan only acts at scroll
offset 0; each pan step goes through the pure `pull` reducer, which returns the next state and its
effects. Crossing the arm distance gives one light haptic; an armed release runs the screen's
`onRefresh`: the list calls `client.resync()`, which re-sends `hello` so the desktop answers with a
fresh `state.snapshot` in order with its delta stream (no `rpc`, so a delta can never pass it). The
snapshot lands in the board store as every snapshot does; `Refreshing` stays at least
`motion.refreshMin`. The list's cards are one flat keyed sequence, so a column change is a move;
presses scale, and screens slide in by direction.

```mermaid
flowchart LR
  pan[PullScroll pan] --> model[pull reducer]
  model --> tick[armed haptic]
  model --> refresh[onRefresh]
  refresh --> resync[client resync: hello]
  resync --> board[board store snapshot]
  model --> indicator[PullIndicator]
  board --> entries[flat list entries]
  entries --> pop[Needs-you pop]
  entries --> press[press scale]
  press --> screen[screen transition]
```

| node      | what it does                                                         | ref                                               |
| --------- | -------------------------------------------------------------------- | ------------------------------------------------- |
| pan       | the pull gesture at offset 0, runs each effect once                  | `mobile/src/ui/PullScroll.tsx:PullScroll`         |
| model     | the pull machine: state plus effects for every (state, event) pair   | `mobile/src/screens/pullModel.ts:pull`            |
| tick      | one light haptic per crossing into Armed                             | `mobile/src/ui/haptics.ts:pullArmed`              |
| refresh   | the screen's refresh, held at least `motion.refreshMin`              | `mobile/src/ui/PullScroll.tsx:refreshMin`         |
| resync    | re-sends `hello`; resolves on the next snapshot, one pending at once | `mobile/src/connection/client.ts:resync`          |
| board     | the snapshot replaces the board; `snapshotSeq` ends a failed pull    | `mobile/src/screens/boardStore.ts:snapshotSeq`    |
| indicator | the disk, arc and line: Pull / Release / Refreshing                  | `mobile/src/ui/PullIndicator.tsx:PullIndicator`   |
| entries   | headers and rows in one keyed sequence, stagger on first show        | `mobile/src/screens/listItems.ts:listEntries`     |
| pop       | the cards that moved into Needs you since the last render            | `mobile/src/screens/listItems.ts:poppedIds`       |
| press     | press scale, composed with the caller's press handlers               | `mobile/src/ui/pressScale.ts:usePressScale`       |
| screen    | forward, back or fade between screens                                | `mobile/src/screens/transition.ts:slideDirection` |
