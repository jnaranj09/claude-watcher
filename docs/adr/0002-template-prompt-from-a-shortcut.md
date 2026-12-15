# 0002 — A template's initial prompt can point to a shortcut; parameters live with the text

Status: accepted (2026-12-15)

## Context

The owner wants one place to keep a prompt that both the expander box and session templates use
(owner, 2026-12-14). Today:

- A template holds its own `initialPrompt` (≤ 2000 chars, no `$*`, `$n` continuous from `$1`) and
  one `params` row per `$n` (label, regex, max length). The prompt runs only on HTTP API creates
  (`POST /v1/sessions`) and phone launches (`sessions.launch`). The desktop's `+ New session`
  ignores it. A Reopen runs it again.
- A shortcut holds `text` (≤ 500 chars, `$1..$9`, `$*`, `$$`) and no parameters. Nothing
  references a shortcut.
- Values from an outside caller are checked by `validateArgs` (count, length, control
  characters, the anchored regex), then the expanded prompt is refused if it matches `/^\s*-/`
  (`api/templateLaunch.ts`), then `composeClaudeCommand` passes it after ` -- `.
- A parameter's regex is required; an author who wants no limit types `^.*$`.
- The phone protocol is checked by exact match (`PROTOCOL_VERSION` 5). The phone parses
  `ApiTemplate` with a `.strict()` schema.

## Decision

1. **A template points to a shortcut by id.** `Template.promptShortcutId: string | null`, default
   null, added next to `initialPrompt` and `params` (owner pick, approach 1). When it is set,
   `initialPrompt` is null and `params` is `[]` (a whole-object refine). No file version bump.
2. **Parameters live with the text.** A shortcut gains `params` (the same row shape as a
   template's), default `[]`. A shortcut whose `params` is not empty has exactly one row per
   distinct `$n`. One shared row schema (`ArgRuleSchema`) serves both stores.
3. **Any text is an explicit choice.** `pattern: string | null`; null means any text and is set
   only by the form's per-parameter **Any text** switch, which shows a warning (owner, after the
   security review). A missing max length is filled with the cap (200) by the form.
4. **The link is read at launch, never copied.** One pure function in `src/shared/`
   (`resolveTemplatePrompt`) turns a template plus the shortcut list into
   `none | ready {text, params} | broken {reason: 'missing' | 'unqualified'}`.
5. **One owner decides the prompt.** `planTemplatePrompt(template, shortcuts, choice)` in main is
   called by every door: the HTTP create (always `run`), the phone launch and the desktop launch
   (`run` or `skip`), and returns a code each door only maps to its own status. `skip` launches
   with no prompt, a broken one included; `run` on a broken link is refused with
   `template_prompt_broken`; `run` on no prompt is `template_has_no_prompt` (today's HTTP code).
6. **A link never breaks through the app.** A shortcut qualifies for a template when it has no
   `$*`, has a rule for every `$n` (or no `$n`), does not match `/^\s*-/`, and is global or in the
   template's workspace (its text is never blank or holds control characters: the shortcut schema
   refuses those). Main refuses (`shortcut_in_use`) a shortcut delete, re-scope or edit that would
   leave a template pointing at a shortcut that no longer qualifies, and refuses a template save
   that points at one that does not (`prompt_shortcut_invalid`). Both stores answer in one
   synchronous main step, so no two saves interleave.
7. **The phone launches only the prompt it showed.** The list carries `promptVersion` (a hash of
   the resolved prompt, for every kind: ready, none and broken); the phone sends it back on `run`
   and on `skip` (a template launch without one is refused), and main refuses a mismatch with
   `prompt_changed` as the first row of `planTemplatePrompt`, after the door's own template and
   folder checks (owner, 2026-12-14).
8. **A Reopen runs no initial prompt** on any door (owner, 2026-12-14). `mintSpawn`, which every
   spawn goes through, passes the prompt only while the launch has no session id yet, so the
   first spawn gets it whichever path makes it.
9. **`PROTOCOL_VERSION` goes to 6**: the launch body changes shape and `ApiTemplate` gains fields
   and a nullable `pattern`, which a version-5 phone's strict parse would refuse.

## Consequences

The three audits below are the architect skill's system-layer checks: idempotency, compatibility,
and security assumptions.

- **Idempotency.** A launch sent twice starts two sessions, as today. Saves and deletes are
  whole-row writes; a repeated delete of a gone shortcut is a no-op. The in-use check reads the
  current templates in the same synchronous step as the write.
- **Compatibility.**
  - Old files load: every new key has a `.default()`, and the v2 shortcut migration sets
    `params: []` itself.
  - An older app reading a newer file: it strips `promptShortcutId` and shortcut `params` (no
    passthrough), so such a template loads with no prompt, and a save there drops the link. A
    `pattern: null` row fails the older schema, so that file is backed up and reset
    (`loadPersistedOrReset`). Downgrade is not supported; the backup keeps the data.
  - A phone on protocol 5 gets `version_mismatch` and is told to update, as with every bump.
  - HTTP API callers: `GET /templates` `params[].pattern` can be null, and `promptBroken` and
    `promptVersion` are added; the OpenAPI document is generated from the schema. A Reopen of an
    API-created session no longer runs its prompt.
  - A link can still break outside the app: a shortcuts file reset (corrupt) or hand edit, the
    in-memory shortcuts store fallback, or a cascade whose templates write the disk refused.
    `resolveTemplatePrompt` reports it `broken`; `run` is refused at every door, `skip` launches,
    and the Templates dialog shows it so the operator can fix it (technical-taste §11,
    "Orphaned reference").
- **Security.**
  - The trust line does not move by default: an outside caller (HTTP, phone) sends a template id
    and values, never prose. The prose is the template's or a shortcut's text, written by the
    operator in the app.
  - A parameter with **Any text** on lets a caller write up to its max length of single-line prose
    into claude's prompt. It needs the operator's explicit switch and shows a warning; it is an
    accepted risk in `.claude/rules/api.md` and threat row T-A6. The guards that stay: count, max
    length, no control characters, the `/^\s*-/` check on the result, and ` -- ` before the
    positional prompt.
  - `GET /templates` and the phone's list now return a linked shortcut's text: the same config the
    API already exposes for templates.
  - The renderer sends a template id, a name and a run/skip choice with values for a desktop
    launch; main resolves and expands (technical-taste §2: "the renderer sends a template id and
    main stamps everything else").
  - The desktop now passes a prompt as claude's positional argument. technical-taste.md §11 lists
    this as the one exception to "never auto-submit" (owner, 2026-12-14), and the operator can skip
    it in-app.
