import js from '@eslint/js';
import simpleImportSort from 'eslint-plugin-simple-import-sort';
import sonarjs from 'eslint-plugin-sonarjs';
import svelte from 'eslint-plugin-svelte';
import globals from 'globals';
import ts from 'typescript-eslint';
import layout from './scripts/eslint-layout.mjs';

// Every rule is an error, and the whole codebase meets them all: no problems are recorded as exceptions.
// An eslint-disable comment is only for a rule that is wrong in one place, with the reason.
// Formatting is Prettier's job (`npm run format`); no rule here checks spacing or line breaks.
export default ts.config(
  {
    ignores: ['dist/', 'test-results/', '.playwright-mcp/', 'public/'],
  },
  js.configs.recommended,
  ts.configs.recommended,
  svelte.configs.recommended,
  sonarjs.configs.recommended,
  {
    plugins: { layout, 'simple-import-sort': simpleImportSort },
    languageOptions: { globals: { ...globals.browser, ...globals.webextensions } },
    rules: {
      'sonarjs/cognitive-complexity': ['error', 15],
      // The code base writes short guards on one line (`if (a) b(); c();`) and nests ternaries and
      // template literals on purpose; these rules only restate that style.
      'sonarjs/no-unenclosed-multiline-block': 'off',
      'sonarjs/no-nested-conditional': 'off',
      'sonarjs/no-nested-template-literals': 'off',
      // `void promise` marks a promise that is deliberately not awaited.
      'sonarjs/void-use': 'off',
      // One layout for every file (README.md, "Layout"). A class reads fields, constructor, public methods,
      // private methods; a handler written as an arrow function (`private scrolled = () => {…}`) is a
      // method. A module is imported once. The `layout/` rules are this repository's own
      // (scripts/eslint-layout.mjs).
      '@typescript-eslint/member-ordering': [
        'error',
        {
          default: 'never',
          classes: [
            'public-field',
            'private-field',
            'constructor',
            ['public-method', 'public-get', 'public-set'],
            ['private-method', 'private-get', 'private-set'],
          ],
        },
      ],
      'no-duplicate-imports': 'error',
      // Imports in one group, with no blank lines: an import that only runs code (a polyfill), packages,
      // `../` folders, `./` files, then styles. Each is in alphabetical order, as are the names in braces.
      'simple-import-sort/imports': [
        'error',
        {
          groups: [
            [
              String.raw`^\u0000(?!.*\.css$)`,
              String.raw`^@?\w`,
              String.raw`^\.\./`,
              String.raw`^\./`,
              String.raw`^\u0000.*\.css$`,
            ],
          ],
        },
      ],
    },
  },
  {
    // The rest of the layout, for the extension itself: the order of a file's parts, how constants are
    // named, and the comment a file opens with. Tests and scripts keep only the import order.
    files: ['src/**'],
    rules: {
      'layout/order': 'error',
      'layout/blank-lines': 'error',
      'layout/constant-case': 'error',
      'layout/file-comment': 'error',
    },
  },
  {
    // Size limits, in lines of code (no blanks or comments), for the extension itself. Stricter than
    // SonarJS's own 1000 and 200, which let files of 2,000 lines through. Tests and scripts are exempt:
    // a test or a browser-check run reads best as one long sequence.
    files: ['src/**'],
    rules: {
      'sonarjs/max-lines': ['error', { maximum: 600 }],
      'sonarjs/max-lines-per-function': ['error', { maximum: 100 }],
    },
  },
  {
    files: ['**/*.svelte', '**/*.svelte.ts'],
    languageOptions: { parserOptions: { parser: ts.parser, extraFileExtensions: ['.svelte'] } },
    // `{@render snippet()}` is not a use of a return value.
    rules: { 'sonarjs/no-use-of-empty-return-value': 'off' },
  },
  {
    files: ['scripts/**', '*.config.{js,ts}'],
    languageOptions: { globals: globals.node },
    rules: {
      // Scripts check with node:assert outside a test runner, and run git and npm from PATH.
      'sonarjs/assertions-in-test-cases': 'off',
      'sonarjs/no-os-command-from-path': 'off',
    },
  },
  {
    files: ['tests/**'],
    rules: {
      // Fixtures use sample addresses, exact float results and small seeded PRNGs.
      'sonarjs/no-hardcoded-ip': 'off',
      'sonarjs/no-clear-text-protocols': 'off',
      'sonarjs/no-floating-point-equality': 'off',
      'sonarjs/no-nested-assignment': 'off',
      'sonarjs/super-linear-regex': 'off',
    },
  },
  {
    // Polyfills and their tests handle built-ins of any shape.
    files: ['src/pdf/polyfills/*.ts', 'tests/polyfills.test.ts'],
    rules: { '@typescript-eslint/no-explicit-any': 'off' },
  },
);
