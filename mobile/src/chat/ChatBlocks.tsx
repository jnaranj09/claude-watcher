// One answer's `ChatBlock` tree as native views (spec 2026-12-16 "Phone" Rendering; ADR 0004,
// I13, I16): `View` and `Text`, a sideways `ScrollView` for code and tables, never HTML or a
// WebView, so text that looks like markup is drawn as text. Paragraph text is `selectable` (a
// partial copy by long press). The tree is at most `CHAT_BLOCK_DEPTH_MAX` deep in blocks and in
// spans and at most `CHAT_BLOCKS_MAX` blocks (the schema checked it), so the recursion is bounded.
//
// Links: the href is parsed once, `u = new URL(href)`; only `http:` and `https:` are tappable, and a
// tap hands `u` to `onLink` (the sheet), nothing opens here. Any other link, or one that does not
// parse, is plain text.
// Test ids: the n-th tappable link is `chat-link-<itemId>-<n>`, the n-th code block's Copy
// `chat-code-copy-<itemId>-<n>`, both counted in document order from 0.
import type { ReactNode } from 'react'
import { ScrollView, Text as NativeText, View } from 'react-native'
import type { ChatBlock, Span } from '@shared/remote/chat'
import { WORDS } from '../copy'
import { Text } from '../ui/Text'
import { useColors } from '../ui/theme'
import { monoFamily, shape, size, space, type ColorRoles, type TypeName } from '../ui/tokens'
import { CopyButton } from './CopyButton'

export interface ChatBlocksProps {
  blocks: readonly ChatBlock[]
  itemId: string
  /** What a cut code block's Copy copies: the whole message, as the message's Copy does (D43). */
  messageText: () => string | Promise<string>
  onCopyFailed: (line: string) => void
  /** A code block's copy succeeded. */
  onCopied?: (() => void) | undefined
  onLink: (url: URL) => void
}

const HEADING: Record<1 | 2 | 3 | 4 | 5 | 6, TypeName> = {
  1: 'titleLarge',
  2: 'titleMedium',
  3: 'titleSmall',
  4: 'titleSmall',
  5: 'titleSmall',
  6: 'titleSmall'
}

/** One walk over the tree: the counters number links and code blocks in document order. */
interface Walk {
  props: ChatBlocksProps
  c: ColorRoles
  links: number
  codes: number
}

/** The parsed link when it is `http:` or `https:`, else null. On the phone the global `URL` is the
 *  WHATWG one Expo installs (`expo/src/winter/runtime.native.ts` puts `whatwg-url-minimum` in place
 *  of React Native's regex shim), so `u.host` and `u.href` are what a browser opens, as under Node. */
function webLink(href: string): URL | null {
  try {
    const u = new URL(href)
    return u.protocol === 'http:' || u.protocol === 'https:' ? u : null
  } catch {
    return null
  }
}

function spans(walk: Walk, list: readonly Span[]): ReactNode[] {
  return list.map((span, i) => spanNode(walk, span, i))
}

function spanNode(walk: Walk, span: Span, key: number): ReactNode {
  const { c } = walk
  switch (span.kind) {
    case 'text':
      return span.text
    case 'break':
      return '\n'
    case 'strong':
      return (
        <NativeText key={key} style={{ fontWeight: '600' }}>
          {spans(walk, span.spans)}
        </NativeText>
      )
    case 'emphasis':
      return (
        <NativeText key={key} style={{ fontStyle: 'italic' }}>
          {spans(walk, span.spans)}
        </NativeText>
      )
    case 'strike':
      return (
        <NativeText key={key} style={{ textDecorationLine: 'line-through' }}>
          {spans(walk, span.spans)}
        </NativeText>
      )
    case 'code':
      return (
        <NativeText key={key} style={{ fontFamily: monoFamily, backgroundColor: c.surfHi }}>
          {span.text}
        </NativeText>
      )
    case 'link': {
      const link = webLink(span.href)
      if (link === null) return <NativeText key={key}>{spans(walk, span.spans)}</NativeText>
      const n = walk.links
      walk.links += 1
      return (
        <NativeText
          key={key}
          testID={`chat-link-${walk.props.itemId}-${n}`}
          accessibilityRole="link"
          onPress={() => walk.props.onLink(link)}
          style={{ color: c.primary, textDecorationLine: 'underline' }}
        >
          {spans(walk, span.spans)}
        </NativeText>
      )
    }
  }
}

function blockList(walk: Walk, list: readonly ChatBlock[]): ReactNode[] {
  return list.map((block, i) => blockNode(walk, block, i))
}

function blockNode(walk: Walk, block: ChatBlock, key: number): ReactNode {
  const { c } = walk
  switch (block.kind) {
    case 'heading':
      return (
        <Text key={key} variant={HEADING[block.level]} accessibilityRole="header" selectable>
          {spans(walk, block.spans)}
        </Text>
      )
    case 'paragraph':
      return (
        <Text key={key} variant="chatBody" selectable>
          {spans(walk, block.spans)}
        </Text>
      )
    case 'rule':
      return <View key={key} style={{ height: size.hairline, backgroundColor: c.outlineVar }} />
    case 'list':
      return (
        <View key={key} style={{ gap: space.xs }}>
          {block.items.map((item, i) => (
            <View key={i} style={{ flexDirection: 'row', gap: space.sm }}>
              <Text variant="chatBody" tone="onVar">
                {block.ordered ? `${(block.start ?? 1) + i}.` : '•'}
              </Text>
              <View style={{ flex: 1, gap: space.xs }}>{blockList(walk, item)}</View>
            </View>
          ))}
        </View>
      )
    case 'quote':
      return (
        <View
          key={key}
          style={{
            borderLeftWidth: size.outlineFocus,
            borderLeftColor: c.outlineVar,
            paddingLeft: space.md,
            gap: space.sm
          }}
        >
          {blockList(walk, block.blocks)}
        </View>
      )
    case 'code':
      return codeBlock(walk, block, key)
    case 'table':
      return tableBlock(walk, block, key)
  }
}

function codeBlock(
  walk: Walk,
  block: Extract<ChatBlock, { kind: 'code' }>,
  key: number
): ReactNode {
  const { c, props } = walk
  const n = walk.codes
  walk.codes += 1
  return (
    <View
      key={key}
      style={{ backgroundColor: c.surfHi, borderRadius: shape.sm, overflow: 'hidden' }}
    >
      <View
        style={{
          flexDirection: 'row',
          alignItems: 'center',
          justifyContent: 'space-between',
          paddingLeft: space.md
        }}
      >
        <Text variant="labelMedium" tone="onVar">
          {block.lang ?? ''}
        </Text>
        <CopyButton
          label={WORDS.copy}
          testID={`chat-code-copy-${props.itemId}-${n}`}
          // A cut block holds only its first part: its Copy copies the whole message (D43).
          getText={block.cut ? props.messageText : () => block.text}
          onFailed={props.onCopyFailed}
          onCopied={props.onCopied}
        />
      </View>
      <ScrollView
        horizontal
        // A cut block's note below brings its own top inset, so the body adds no bottom one.
        contentContainerStyle={
          block.cut
            ? { paddingHorizontal: space.md }
            : { paddingHorizontal: space.md, paddingBottom: space.md }
        }
      >
        <Text mono variant="bodyMedium" selectable>
          {block.text}
        </Text>
      </ScrollView>
      {block.cut ? (
        <View style={{ paddingHorizontal: space.md, paddingVertical: space.sm }}>
          <Text variant="bodySmall" tone="onVar">
            {WORDS.longCode}
          </Text>
        </View>
      ) : null}
    </View>
  )
}

/** Drawn column by column, so every column is as wide as its widest cell; the table scrolls
 *  sideways, so a cell never wraps. Only a cell with a line break is taller than one line, and it
 *  makes its row taller in its own column only. */
function tableBlock(
  walk: Walk,
  block: Extract<ChatBlock, { kind: 'table' }>,
  key: number
): ReactNode {
  const { c } = walk
  const cell = (
    spanList: readonly Span[],
    header: boolean,
    column: number,
    k: number
  ): ReactNode => (
    <View
      key={k}
      style={{
        paddingHorizontal: space.sm,
        paddingVertical: space.xs,
        borderBottomWidth: size.hairline,
        borderColor: c.outlineVar,
        alignItems:
          block.align[column] === 'right'
            ? 'flex-end'
            : block.align[column] === 'center'
              ? 'center'
              : 'flex-start'
      }}
    >
      <Text variant={header ? 'titleSmall' : 'bodyMedium'} selectable>
        {spans(walk, spanList)}
      </Text>
    </View>
  )
  return (
    <ScrollView key={key} horizontal>
      <View style={{ flexDirection: 'row' }}>
        {block.header.map((head, column) => (
          <View key={column}>
            {cell(head, true, column, -1)}
            {block.rows.map((cells, r) => cell(cells[column] ?? [], false, column, r))}
          </View>
        ))}
      </View>
    </ScrollView>
  )
}

export function ChatBlocks(props: ChatBlocksProps): React.JSX.Element {
  const c = useColors()
  const walk: Walk = { props, c, links: 0, codes: 0 }
  return <View style={{ gap: space.md }}>{blockList(walk, props.blocks)}</View>
}
