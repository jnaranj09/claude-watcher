// F8 — the value fields' state for the name dialog's template prompt (SessionNamePrompt.tsx draws
// them). The renderer checks the values for the hint and the greyed Create only; main decides.
// NEVER logs a value: operator content.
import { useState } from 'react'
import { expandResolvedPrompt } from '../../../../shared/prompt/templateArgs'
import { argProblemLine } from '../../../../shared/copy/promptTerms'
import type { SessionNameDialogPrompt } from './SessionNameDialog'

export interface PromptValues {
  values: string[]
  setValue: (index: number, value: string) => void
  /** design.md "once dirty": set by an edit of any value field or a refused submit. */
  dirty: boolean
  markDirty: () => void
  /** The values when `expandResolvedPrompt` accepts them, else null (no ready prompt too). */
  args: string[] | null
  /** The hint's line once dirty, else null. */
  problem: string | null
}

/** The value fields' state. One entry per parameter of a ready prompt; empty otherwise. */
export function usePromptValues(prompt: SessionNameDialogPrompt | undefined): PromptValues {
  const params = prompt?.kind === 'ready' ? prompt.params : []
  const [stored, setStored] = useState<string[]>([])
  const [dirty, setDirty] = useState(false)
  const values = params.map((_, i) => stored[i] ?? '')
  const ready = prompt?.kind === 'ready' ? prompt : null
  const accepted = ready !== null && expandResolvedPrompt(ready, values).ok
  return {
    values,
    setValue: (index, value) => {
      setStored(values.map((v, i) => (i === index ? value : v)))
      setDirty(true)
    },
    dirty,
    markDirty: () => setDirty(true),
    args: accepted ? values : null,
    problem: ready !== null && dirty ? argProblemLine(ready, values) : null
  }
}
