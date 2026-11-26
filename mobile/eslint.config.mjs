// The phone app's own lint (the root eslint ignores `mobile/`). The rules that carry over from the
// desktop: type-checked `no-floating-promises`, `consistent-type-imports`, exhaustive switches.
// The design rules (no raw spacing numbers, no `allowFontScaling={false}`) arrive with
// `src/ui/` in step 8c.
import js from '@eslint/js'
import tseslint from 'typescript-eslint'
import reactHooks from 'eslint-plugin-react-hooks'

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
  { files: ['scripts/terminal-page.js'], languageOptions: { globals: { window: 'readonly' } } },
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
