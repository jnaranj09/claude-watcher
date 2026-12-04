// The phone app's own lint (the root eslint ignores `mobile/`). The rules that carry over from the
// desktop: type-checked `no-floating-promises`, `consistent-type-imports`, exhaustive switches.
// The design rules (spec §9, `.claude/rules/mobile-design.md`): no raw spacing or size numbers
// outside `src/ui/tokens.ts`, and no `allowFontScaling={false}` anywhere.
import js from '@eslint/js'
import tseslint from 'typescript-eslint'
import reactHooks from 'eslint-plugin-react-hooks'

const APP_FILES = ['App.tsx', 'src/**/*.{ts,tsx}']
const SPACING_KEYS =
  '/^(padding|margin|gap$|rowGap$|columnGap$|width$|height$|minWidth$|minHeight$|maxWidth$|maxHeight$)/'
const TOKEN_MESSAGE =
  'A raw spacing or size number: use a token from src/ui/tokens.ts (space, size, touch, control).'
const RAW_SPACING = [
  // A hex colour: colours are roles in tokens.ts.
  {
    selector: 'Literal[value=/^#[0-9a-fA-F]{3,8}$/]',
    message: 'A raw colour: use a role from src/ui/tokens.ts (useColors).'
  },
  { selector: `Property[key.name=${SPACING_KEYS}] > Literal[value>0]`, message: TOKEN_MESSAGE },
  {
    selector: `Property[key.name=${SPACING_KEYS}] > UnaryExpression > Literal`,
    message: TOKEN_MESSAGE
  },
  // `size.indicator * 3` is a raw size too: a number in arithmetic hides it from the selectors above.
  {
    selector: `Property[key.name=${SPACING_KEYS}] > BinaryExpression Literal[value>0], Property[key.name=${SPACING_KEYS}] > BinaryExpression > Literal[value>0]`,
    message: TOKEN_MESSAGE
  }
]
// `allowFontScaling` stays on everywhere: the type scale follows the system font size.
const FONT_MESSAGE =
  '`allowFontScaling` is never turned off (spec §9): the text follows the system font size.'
const FONT_SCALING = [
  {
    selector: "JSXAttribute[name.name='allowFontScaling'][value.expression.value=false]",
    message: FONT_MESSAGE
  },
  { selector: "Property[key.name='allowFontScaling'][value.value=false]", message: FONT_MESSAGE }
]

export default tseslint.config(
  {
    ignores: [
      'modules/**/android/build/**',
      'android/**',
      'ios/**',
      'node_modules/**',
      'dist/**',
      'assets/**',
      '.expo/**'
    ]
  },
  js.configs.recommended,
  ...tseslint.configs.recommended,
  {
    files: ['**/*.{ts,tsx}'],
    languageOptions: {
      parserOptions: { projectService: true, tsconfigRootDir: import.meta.dirname }
    },
    plugins: { 'react-hooks': reactHooks },
    rules: {
      ...reactHooks.configs.recommended.rules,
      '@typescript-eslint/no-floating-promises': 'error',
      '@typescript-eslint/consistent-type-imports': 'error',
      '@typescript-eslint/switch-exhaustiveness-check': 'error'
    }
  },
  {
    // Spacing and sizes come from `tokens.ts` (`space`, `size`, `touch`, `control`). A literal 0 is
    // not a spacing decision and stays allowed.
    files: APP_FILES,
    ignores: ['src/ui/tokens.ts', 'src/**/*.test.{ts,tsx}', 'src/ui/testing/**'],
    rules: { 'no-restricted-syntax': ['error', ...FONT_SCALING, ...RAW_SPACING] }
  },
  {
    files: ['src/ui/tokens.ts'],
    rules: { 'no-restricted-syntax': ['error', ...FONT_SCALING] }
  },
  {
    files: ['scripts/terminal-page.js'],
    languageOptions: { globals: { window: 'readonly', document: 'readonly' } }
  },
  {
    files: ['**/*.{js,mjs,cjs}'],
    rules: { '@typescript-eslint/no-require-imports': 'off' }, // metro.config.js is CommonJS
    languageOptions: {
      globals: {
        require: 'readonly',
        module: 'writable',
        __dirname: 'readonly',
        console: 'readonly',
        process: 'readonly'
      }
    }
  }
)
