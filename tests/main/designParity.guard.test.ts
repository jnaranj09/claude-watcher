// Design parity (design.md "UI pipeline" stage 3): every component of design/desktop-ui.fig is one
// primitive in src/renderer/src/components/, and every primitive is in the design file. Default
// mapping: `Button/Primary` → `Button/Button`, variant `primary`; design/design-map.json holds only
// the exceptions. Every component file must be one of: drawn in the design, a PART of a primitive,
// or in a FEATURE folder. A new file or folder is none of them, so it fails until someone decides.
// Variants: the union a primitive exports must equal the design's variants. A size or a state is
// not compared (limit: only the unions named by `<Name>Variant` or VARIANT_TYPE are read).
import { readdirSync } from 'node:fs'
import { join, resolve } from 'node:path'
import ts from 'typescript'
import { describe, expect, it } from 'vitest'
import { ROOT, readDesign, readDesignMap } from './designSource'
import type { DesignMap } from './designSource'
import { parseSource } from './sourceScan'

const COMPONENTS = resolve(ROOT, 'src/renderer/src/components')

/** Component files with no design of their own, inside a primitive's folder. Each: why. */
const PARTS: Record<string, string> = {
  'FavoriteToggle/PinIcon': 'the glyph drawn inside FavoriteToggle',
  'Popover/PopoverSubmenu': 'opens a second Popover beside a row; the box is Popover',
  'TagChip/TagChipRow': 'layout only: TagChips on one line, `+N` for the rest',
  'TagChip/TagPathLabel': 'plain text, parent and leaf of a tag name'
}

/** Folders that COMPOSE primitives into one surface, or draw nothing: designed per spec, not in the
 *  component library. A folder used by more than one surface is a primitive: draw it instead. */
const FEATURE_FOLDERS: readonly string[] = [
  'AppMenu',
  'attention',
  'board',
  'Calendar',
  'ContextDialog',
  'ExpanderBox',
  'FilterBar',
  'FilterChips',
  'GoalsDialog',
  'Icon',
  'MemoryDialog',
  'NewSessionMenu',
  'ParamRows',
  'PastSessionsDialog',
  'Presence',
  'QuitGuard',
  'RulesDialog',
  'ScopeFilter',
  'ServerHealthBanner',
  'SessionNameDialog',
  'SessionsDialog',
  'Settings',
  'ShortcutsDialog',
  'SplitDivider',
  'StopConfirm',
  'StorageNotice',
  'TagIndicator',
  'TagMenu',
  'TagPicker',
  'TagsDialog',
  'TaskRow',
  'TemplatesDialog',
  'WorkspacesDialog',
  'WorkspaceSwitcher'
]

/** The exported union that names a primitive's variants, where it is not `<Name>Variant`. */
const VARIANT_TYPE: Record<string, string> = {
  'Callout/Callout': 'CalloutTone',
  'CountPill/CountPill': 'CountKind',
  'StatusDot/StatusDot': 'DotStatus'
}

const folderOf = (file: string): string => file.split('/')[0] ?? file

/** `Folder/File` of every component file, no extension; tests are not components. */
function componentFiles(dir: string): string[] {
  return readdirSync(dir, { withFileTypes: true, recursive: true })
    .filter((e) => e.isFile() && e.name.endsWith('.tsx') && !e.name.includes('.test.'))
    .map((e) => join(e.parentPath, e.name).slice(dir.length + 1, -'.tsx'.length))
    .sort()
}

/** The string literals of the exported union `name`, or null when the file exports no such type;
 *  throws when it is not a union of strings. */
export function unionOf(name: string, sf: ts.SourceFile): string[] | null {
  for (const st of sf.statements) {
    if (!ts.isTypeAliasDeclaration(st) || st.name.text !== name) continue
    if (st.modifiers?.some((m) => m.kind === ts.SyntaxKind.ExportKeyword) !== true) continue
    const parts = ts.isUnionTypeNode(st.type) ? [...st.type.types] : [st.type]
    return parts
      .map((p) => {
        if (ts.isLiteralTypeNode(p) && ts.isStringLiteral(p.literal)) return p.literal.text
        throw new Error(`${name} is not a union of string literals`)
      })
      .sort()
  }
  return null
}

export function defaultMapping(name: string): { component: string; variant?: string } {
  const [head = name, ...rest] = name.split('/')
  const component = `${head}/${head}`
  const variant = rest.join('/')
  if (variant === '') return { component }
  return { component, variant: variant.charAt(0).toLowerCase() + variant.slice(1) }
}

interface Input {
  design: readonly string[]
  map: DesignMap['components']
  files: readonly string[]
  parts: Record<string, string>
  features: readonly string[]
  /** Primitive file → the variants its code exports; no entry when it has none. */
  variants: Record<string, readonly string[]>
}

interface Drift {
  duplicate: string[]
  staleMap: string[]
  missingFile: string[]
  undesigned: string[]
  staleList: string[]
  variantNotInCode: string[]
  variantNotInDesign: string[]
}

export function parityDrift({ design, map, files, parts, features, variants }: Input): Drift {
  const drawn = design.map((name) => ({ name, ...(map[name] ?? defaultMapping(name)) }))
  const mapped = new Set(drawn.map((d) => d.component))
  const inDesign = new Set(
    drawn.flatMap((d) => (d.variant === undefined ? [] : [`${d.component}:${d.variant}`]))
  )
  const inCode = new Set(
    Object.entries(variants).flatMap(([file, names]) => names.map((v) => `${file}:${v}`))
  )
  const folders = new Set(files.map(folderOf))
  const isDefault = (name: string): boolean => {
    const d = defaultMapping(name)
    return map[name]?.component === d.component && map[name].variant === d.variant
  }
  return {
    duplicate: design.filter((name, i) => design.indexOf(name) !== i),
    staleMap: Object.keys(map).filter((name) => !design.includes(name) || isDefault(name)),
    missingFile: drawn.filter((d) => !files.includes(d.component)).map((d) => d.name),
    undesigned: files.filter(
      (f) => !mapped.has(f) && parts[f] === undefined && !features.includes(folderOf(f))
    ),
    staleList: [
      ...Object.keys(parts).filter((f) => mapped.has(f) || !files.includes(f)),
      ...features.filter((f) => !folders.has(f) || [...mapped].some((m) => folderOf(m) === f))
    ],
    variantNotInCode: [...inDesign].filter((v) => !inCode.has(v)),
    variantNotInDesign: [...inCode].filter((v) => !inDesign.has(v))
  }
}

const clean: Drift = {
  duplicate: [],
  staleMap: [],
  missingFile: [],
  undesigned: [],
  staleList: [],
  variantNotInCode: [],
  variantNotInDesign: []
}

describe('parityDrift', () => {
  const agreed: Input = {
    design: ['Button/Ghost', 'Button/Primary', 'Card', 'Menu'],
    map: { Menu: { component: 'Menu/MenuParts' } },
    files: ['Button/Button', 'Card/Card', 'Card/Glyph', 'Menu/MenuParts', 'Page/Page'],
    parts: { 'Card/Glyph': 'probe' },
    features: ['Page'],
    variants: { 'Button/Button': ['ghost', 'primary'] }
  }

  it('is clean when the design and the code agree', () => {
    expect(parityDrift(agreed)).toEqual(clean)
  })

  it.each<[string, Partial<Input>, Partial<Drift>]>([
    ['a component drawn twice', { design: [...agreed.design, 'Card'] }, { duplicate: ['Card'] }],
    [
      'a map entry that repeats the default',
      { map: { ...agreed.map, Card: { component: 'Card/Card' } } },
      { staleMap: ['Card'] }
    ],
    [
      'a map entry for a component that is gone',
      { map: { ...agreed.map, Old: { component: 'Card/Card' } } },
      { staleMap: ['Old'] }
    ],
    [
      'a design component with no primitive',
      { design: [...agreed.design, 'Chip'] },
      { missingFile: ['Chip'] }
    ],
    [
      'a component file nobody designed or listed',
      { files: [...agreed.files, 'Stray/Stray'] },
      { undesigned: ['Stray/Stray'] }
    ],
    ['a feature folder that is gone', { features: ['Page', 'Old'] }, { staleList: ['Old'] }],
    ['a feature folder that is drawn', { features: ['Page', 'Card'] }, { staleList: ['Card'] }],
    [
      'a variant only in the design',
      { design: [...agreed.design, 'Button/Danger'] },
      { variantNotInCode: ['Button/Button:danger'] }
    ],
    [
      'a variant only in the code',
      { variants: { 'Button/Button': ['ghost', 'link', 'primary'] } },
      { variantNotInDesign: ['Button/Button:link'] }
    ]
  ])('flags %s', (_name, change, expected) => {
    expect(parityDrift({ ...agreed, ...change })).toEqual({ ...clean, ...expected })
  })
})

describe('unionOf', () => {
  const read = (text: string): string[] | null => unionOf('XVariant', parseSource('x.ts', text))

  it('reads an exported union, and nothing from a file without one', () => {
    expect(read("export type XVariant = 'b' | 'a'")).toEqual(['a', 'b'])
    expect(read("type XVariant = 'a'")).toBeNull()
  })

  it('throws when the type is not a union of strings', () => {
    expect(() => read('export type XVariant = string')).toThrow(/union/)
  })
})

describe('design-parity guard', () => {
  it('every design component has one primitive and every primitive is in the design', () => {
    const { components: design } = readDesign()
    const map = readDesignMap().components
    const files = componentFiles(COMPONENTS)
    expect(design.length).toBeGreaterThan(0)
    expect(files.length).toBeGreaterThan(0)
    const variants: Record<string, string[]> = {}
    for (const file of new Set(design.map((n) => (map[n] ?? defaultMapping(n)).component))) {
      if (!files.includes(file)) continue // parityDrift reports it as missingFile
      const type = VARIANT_TYPE[file] ?? `${file.split('/')[1] ?? file}Variant`
      const union = unionOf(type, parseSource(join(COMPONENTS, `${file}.tsx`)))
      if (union !== null) variants[file] = union
      else if (VARIANT_TYPE[file] !== undefined) throw new Error(`${file} exports no ${type}`)
    }
    expect(
      parityDrift({ design, map, files, parts: PARTS, features: FEATURE_FOLDERS, variants })
    ).toEqual(clean)
  })
})
