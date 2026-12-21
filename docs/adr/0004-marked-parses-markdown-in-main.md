# 0004 — `marked` parses Claude's markdown in main, and the wire carries typed blocks, never HTML

Status: accepted (2026-12-16, owner approved the dependency; F17)

## Context

The phone Chat view (ADR 0003) shows Claude's answers formatted, with Copy on each code block.
Claude writes full markdown: headings, nested lists, tables, quotes, fences inside lists, inline
code, links. Neither the desktop nor the phone has a markdown library today.

Taste (technical-taste §5): use as few dependencies as possible, pin any new one exactly, and build
small in-house parts instead of kits.

The text is not fully trusted: Claude's answers can quote web pages and files that carry injected
text. Anything that turns that text into HTML is a script surface.

Options weighed:

- **`marked` in main, typed blocks on the wire.** `marked` 18.4.2, MIT, no dependencies of its own
  (checked on npm 2026-12-16). Its lexer gives a token tree; main maps it to our own types.
- **Our own parser.** No dependency, but we own markdown's edge cases, and Claude uses all of them.
- **`micromark`.** Correct, but about 20 dependencies.
- **A React Native markdown library on the phone.** A phone dependency, and the desktop would
  parse with something else later: two parsers that can disagree.
- **HTML in the phone's existing WebView.** Good text selection, but an HTML surface fed by
  injectable text, needing strict cleaning; it also does not feel native.

## Decision

1. **Main parses with `marked`, lexer only.** Add `marked` pinned exactly (`18.4.2`). Main calls
   its lexer and never its HTML renderer. A guard test fails on any call of `marked.parse`,
   `marked(…)` or `marked.parseInline`, and on any import of `marked` outside the chat adapter's
   folder in `src/main`. The lexer gets at most 16 KiB per item and runs in `try`: a throw
   (`RangeError` on deep nesting) makes the item one paragraph. Its cost is quadratic on some
   inputs (256 KiB of `*a` took 11.7 s in a test run), so the input cap, a lexer time budget per page (150 ms, past it the rest is plain text) and one
   shared cache of lexed items are what keep main fast.
2. **Typed blocks are our contract.** `src/shared` holds `ChatBlockSchema`: heading, paragraph,
   list (ordered or not, nested), code (language and text), quote, table, rule; inline spans: text,
   strong, emphasis, strikethrough, code, link (`href` as a string, the label as spans). A token the
   mapping does not know becomes a paragraph of its raw text. Raw HTML inside markdown stays text.
   Nesting is capped (8 levels of blocks and of spans, 400 blocks per item); deeper content is
   flattened to paragraph text by main and refused by the schema (design review 2026-12-17).
3. **Both ends check the blocks with the same schema** (main before it sends, the phone's frame
   parser on arrival), fail closed.
4. **The phone draws blocks with native views** (`Text`, `View`) from its design system; no phone
   dependency is added. A link opens only for `https:`/`http:`, after the operator's tap.

## Consequences

- One dependency, in main only, small and with no tree of its own. The existing supply-chain gate
  scans it; a major upgrade is its own change, with the mapping tests.
- No HTML anywhere on the path, so injected text cannot run as a page on either side.
- The desktop Chat view later reuses the same blocks with React components: one parser, one
  meaning of each block.
- Rendering limits are ours to choose (for example, a very wide table scrolls sideways), and each
  one is a spec line with a test, not a library quirk.
- If `marked`'s token shape changes in a later major, the mapping tests fail first; unknown tokens
  already degrade to plain text, never to a crash.
