---
flow: shortcut-param-rows
checked: 2026-12-15 — covers promptLinkLookups (main's check of which templates link the shortcut); earlier, ParamRows: an Any text row leaves the pattern cell empty (the switch names it); earlier, covers the shared argRule schema; new doc: the parameter rows shared by the template and shortcut forms (F8)
covers:
  - src/renderer/src/components/ParamRows/ParamRows.tsx
  - src/renderer/src/components/ParamRows/paramDrafts.ts
  - src/renderer/src/components/ShortcutsDialog/ShortcutParams.tsx
  - src/shared/schemas/argRule.ts
  - src/main/persistence/promptLinkLookups.ts
---

# Parameter rows on the shortcut form

Typing in a shortcut's text keeps one parameter row per `$n`: rows already typed are kept, extra
ones are dropped, new ones start empty. The rows are `ParamRows`, the same component the template
form draws. On Save, rows that are all empty send `params: []`; otherwise every row becomes a rule
(Any text is `pattern: null`, an empty Max length is 200). A half-filled set keeps Save off and
shows a hint. Main has the last word: its refusals come back as bare codes and the form maps them
to copy.

```mermaid
flowchart LR
  text[text change] --> sync[syncParamRows]
  sync --> rows[ParamRows]
  rows --> draft[draft rows]
  draft --> rule[rowToRule]
  rule --> save[draftToSaveRequest]
  save --> main[saveShortcut: main decides]
  main --> using[templates linked to it]
  main --> copy[refusal copy]
  tpl[template list] --> used[Used by templates line]
```

| node  | what it does                                                              | ref                                                                              |
| ----- | ------------------------------------------------------------------------- | -------------------------------------------------------------------------------- |
| text  | the text box (or the phrase editor) handler on the shortcut form          | `src/renderer/src/components/ShortcutsDialog/ShortcutForm.tsx:changeText`        |
| sync  | pads or trims the rows to the number of `$n`, keeping typed rows          | `src/renderer/src/components/ParamRows/paramDrafts.ts:syncParamRows`             |
| rows  | one line per row: label, pattern (empty for Any text), max length, switch | `src/renderer/src/components/ParamRows/ParamRows.tsx:ParamRows`                  |
| draft | holds the rows as strings until Save                                      | `src/renderer/src/components/ShortcutsDialog/shortcutForm.ts:toDraft`            |
| rule  | one row to one rule: Any text is null, an empty max is 200                | `src/renderer/src/components/ParamRows/paramDrafts.ts:rowToRule`                 |
| save  | all rows empty is `[]`, a half-filled set is refused before sending       | `src/renderer/src/components/ShortcutsDialog/shortcutForm.ts:draftToSaveRequest` |
| main  | the store write; refuses `shortcut_in_use`, `params_mismatch`             | `src/renderer/src/stores/shortcutsStore.ts:saveShortcut`                         |
| using | main's lookup of the templates whose prompt links this shortcut           | `src/main/persistence/promptLinkLookups.ts:promptLinkLookups`                    |
| copy  | the code inside Electron's wrapped message, mapped to the form's copy     | `src/renderer/src/components/ShortcutsDialog/shortcutForm.ts:shortcutErrorCode`  |
| tpl   | the renderer's template list                                              | `src/renderer/src/stores/templatesStore.ts:selectTemplates`                      |
| used  | names the templates that take their prompt from this shortcut             | `src/renderer/src/components/ShortcutsDialog/ShortcutParams.tsx:ShortcutParams`  |
