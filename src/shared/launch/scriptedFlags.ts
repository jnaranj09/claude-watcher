// Scripted sessions (ADR 0005) — the two flags as they ride a template, a launch request, the
// launch override and a Past record. Each key is present only when on: absent is the one "off"
// form, so an older file or record loads unchanged.

export interface ScriptedFlags {
  scripted?: true | undefined
  canSend?: true | undefined
}

/** Copy the scripted flags that are on, and nothing else: every hop (template → launch request →
 *  launch override, Past record → launch request, a template Save → its row) keeps absent absent. */
export function scriptedFlagsOf(source: ScriptedFlags): { scripted?: true; canSend?: true } {
  return {
    ...(source.scripted === true ? { scripted: true as const } : {}),
    ...(source.canSend === true ? { canSend: true as const } : {})
  }
}
