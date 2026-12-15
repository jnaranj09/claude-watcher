---
flow: desktop-template-launch
checked: 2026-12-15 — covers the shared prompt modules (templatePrompt, templateArgs, promptTerms); the dialog prompt type moved to lib/sessionNameDialogPrompt.ts; a blank Any text value keeps Create greyed (the hint and the button agree); earlier, new doc: the name dialog asks for a template prompt's values, with Skip prompt and a broken state (F8)
covers:
  - src/renderer/src/components/SessionNameDialog/SessionNameDialog.tsx
  - src/renderer/src/components/SessionNameDialog/SessionNamePrompt.tsx
  - src/renderer/src/components/SessionNameDialog/usePromptValues.ts
  - src/renderer/src/lib/namePromptFlow.ts
  - src/renderer/src/lib/sessionNameDialogPrompt.ts
  - src/shared/prompt/templatePrompt.ts
  - src/shared/prompt/templateArgs.ts
  - src/shared/copy/promptTerms.ts
---

# Desktop launch from a template with a prompt

Picking a template under `+ New session` opens the name dialog. App resolves the template's prompt
from the renderer's template and shortcut lists: none (today's dialog), ready (a preview and one
value field per parameter) or broken (a danger Callout, Skip prompt only). The values are checked
in the renderer for the hint and the greyed Create only. Create sends `run` with the values, Skip
prompt sends `skip`; the dialog stays open and busy until main answers. Main resolves the prompt
again and has the last word: a refusal comes back as a bare code and shows as the dialog's toast.

```mermaid
flowchart LR
  pick[template picked] --> resolve[resolve the prompt]
  resolve --> dialog[name dialog]
  dialog --> values[value fields]
  values --> check[hint and greyed Create]
  dialog --> submit[Create or Skip prompt]
  submit --> launch[submitLaunch]
  launch --> main[main decides]
  main --> copy[refusal copy]
```

| node    | what it does                                                         | ref                                                                                     |
| ------- | -------------------------------------------------------------------- | --------------------------------------------------------------------------------------- |
| pick    | the template row opens the create name prompt with its id            | `src/renderer/src/App.tsx:handleTemplateSession`                                        |
| resolve | template + shortcuts to none, ready or broken                        | `src/renderer/src/lib/namePromptFlow.ts:launchDialogPrompt`                             |
| dialog  | the name field, the prompt part and the start buttons                | `src/renderer/src/components/SessionNameDialog/SessionNameDialog.tsx:SessionNameDialog` |
| values  | preview, one `$n <label>` field per parameter, the broken Callout    | `src/renderer/src/components/SessionNameDialog/SessionNamePrompt.tsx:PromptBlock`       |
| check   | the values accepted or not, the hint's line once dirty               | `src/renderer/src/components/SessionNameDialog/usePromptValues.ts:usePromptValues`      |
| submit  | Skip prompt and Create, which is busy, which is greyed               | `src/renderer/src/components/SessionNameDialog/SessionNamePrompt.tsx:PromptButtons`     |
| launch  | busy on the pressed button, sends `{ templateId, name, prompt }`     | `src/renderer/src/lib/namePromptFlow.ts:submitLaunch`                                   |
| main    | the preload bridge to main's launch door, which plans the prompt     | `src/preload/index.ts:launchFromTemplate`                                               |
| copy    | the code inside Electron's wrapped message, mapped to the toast copy | `src/renderer/src/lib/namePromptFlow.ts:launchErrorCopy`                                |
