// F8 — the value fields' state for the name dialog's template prompt (SessionNamePrompt.tsx draws
// them). The renderer checks the values for the hint and the greyed Create only; main decides.
// NEVER logs a value: operator content.
import { useState } from 'react'
import { argProblemLine } from '../../../../shared/copy/promptTerms'
import type { SessionNameDialogPrompt } from '../../lib/sessionNameDialogPrompt'

export interface PromptValues {
  values: string[]
  setValue: (index: number, value: string) => void
  /** design.md "once dirty": set by an edit of any value field or a refused submit. */
  dirty: boolean
  markDirty: () => void
  /** The values when `argProblemLine` finds no problem (so `expandResolvedPrompt` accepts them),
   *  else null (no ready prompt too). */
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
  // One check: `argProblemLine` runs main's `expandResolvedPrompt` itself and also calls a blank
  // Any text value empty (main lets it through). It answers null on a refused expansion only when
  // the count of values differs from the params, and `values` is always sized to the params here.
  // Create stays greyed while it refuses, so the hint and the button never disagree.
  const accepted = ready !== null && argProblemLine(ready, values) === null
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
