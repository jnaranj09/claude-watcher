---
flow: past-filters
checked: 2026-12-11 — filterTerms gains removeTagFilterLabel (the phone tag pill ×); the refusal copy maps in tagTerms are typed by TagWriteRefusal; the view and its words are unchanged
covers:
  - src/shared/filters/pastFilters.ts
  - src/shared/filters/sessionFilters.ts
  - src/shared/copy/filterTerms.ts
  - src/shared/copy/storageTerms.ts
  - src/shared/copy/tagTerms.ts
  - src/shared/filters/calendarGrid.ts
  - mobile/src/screens/pastFiltersStore.ts
  - mobile/src/screens/FilterSheet.tsx
  - mobile/src/screens/DayGrid.tsx
  - mobile/src/ui/DayCell.tsx
---

# Past rows: one view for both apps

The Past list is `pastView`: the name search AND the filters. The desktop Past page and the phone's
Past screen both call it, so the same rows, query, filters, tag list and clock give the same rows
(invariant I13). The words they share (filter labels, tag refusals, the storage error) come from
`src/shared/copy/`.

```mermaid
flowchart LR
  page[Past page or phone screen] --> view[pastView]
  view --> name[name search]
  view --> eff[effectiveFilters]
  eff --> rows[filterPastRows]
  rows --> match[matchesFilters]
  page --> words[shared copy]
```

| node  | what it does                                                      | ref                                                                            |
| ----- | ----------------------------------------------------------------- | ------------------------------------------------------------------------------ |
| page  | the desktop Past page builds its rows from `pastView`             | `src/renderer/src/components/PastSessionsDialog/PastSessionsPage.tsx:pastView` |
| view  | name search AND the filters over the visible tags                 | `src/shared/filters/pastFilters.ts:pastView`                                   |
| name  | trimmed, case-insensitive, anywhere in the name                   | `src/shared/pastSessionView.ts:filterPastByName`                               |
| eff   | drops a picked tag the surface no longer lists                    | `src/shared/filters/sessionFilters.ts:effectiveFilters`                        |
| rows  | maps a Past row to a filter subject (folder = `cwd`)              | `src/shared/filters/pastFilters.ts:filterPastRows`                             |
| match | the one matcher: tags, folders, launched and ended time           | `src/shared/filters/sessionFilters.ts:matchesFilters`                          |
| words | filter labels, tag refusals and the storage error, one owner each | `src/shared/copy/filterTerms.ts:FILTER_TYPE_LABEL`                             |
