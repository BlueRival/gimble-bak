import tseslint from 'typescript-eslint';
import local from './eslint-rules/index.mjs';

// The only source files that may name the `unknown` type: the one place where vendor bytes become a
// typed value, and the function that describes a caught error.
const unknownAllowed = ['packages/core/src/runtime/parse.ts', 'packages/core/src/runtime/describe.ts'];

// The only source file that may reach the clock, timers, randomness and the global fetch. Everything
// else receives them from it.
const edge = ['packages/core/src/runtime/environment.ts'];

const noUnknown = {
  selector:
    "TSUnknownKeyword:not(CatchClause TSUnknownKeyword, CallExpression[callee.property.name='catch'] > ArrowFunctionExpression TSUnknownKeyword)",
  message: 'unknown is allowed only where vendor bytes are parsed and in catch variables. Parse with a schema.',
};
const edgeOnlySyntax = [
  {
    selector: "CallExpression[callee.object.name='Date'][callee.property.name='now']",
    message: 'Use the injected clock.',
  },
  { selector: "NewExpression[callee.name='Date'][arguments.length=0]", message: 'Use the injected clock.' },
  {
    selector: "CallExpression[callee.object.name='Math'][callee.property.name='random']",
    message: 'Use the injected random source.',
  },
];
const edgeOnlyGlobals = [
  { name: 'process', message: 'The library reads no environment. Take the value as an argument.' },
  { name: 'setTimeout', message: 'Use the injected clock.' },
  { name: 'setInterval', message: 'Use the injected clock.' },
  { name: 'fetch', message: 'Use the injected fetch.' },
];

const deepImport = {
  group: ['gimble/*', '!gimble/connector', '@gimble/*/*'],
  message: 'Import only the public entry points of a package.',
};

const complexity = {
  complexity: ['error', { max: 8 }],
  'max-lines-per-function': ['error', { max: 30, skipBlankLines: true, skipComments: true }],
  'max-len': ['error', { code: 120 }],
  'max-statements': ['error', 15],
  'max-depth': ['error', 3],
  'max-nested-callbacks': ['error', 2],
  'max-params': ['error', 3],
  'max-lines': ['error', { max: 500, skipBlankLines: true, skipComments: true }],
};

export default tseslint.config(
  { ignores: ['**/dist/**', 'coverage/**', '.cache/**', 'node_modules/**'] },
  { linterOptions: { noInlineConfig: true, reportUnusedDisableDirectives: 'error' } },
  {
    files: ['**/*.mjs'],
    plugins: { gimble: local },
    rules: { 'gimble/no-recursion': 'error' },
  },
  {
    files: ['packages/*/{src,test}/**/*.ts'],
    extends: [tseslint.configs.strictTypeChecked, tseslint.configs.stylisticTypeChecked],
    languageOptions: { parserOptions: { projectService: true, tsconfigRootDir: import.meta.dirname } },
    plugins: { gimble: local },
    rules: {
      ...complexity,
      'gimble/no-recursion': 'error',
      '@typescript-eslint/no-explicit-any': 'error',
      '@typescript-eslint/no-non-null-assertion': 'error',
      '@typescript-eslint/consistent-type-assertions': ['error', { assertionStyle: 'never' }],
      '@typescript-eslint/ban-ts-comment': 'error',
      // Data is plain objects, so a function member is a property; destructuring it is then safe.
      '@typescript-eslint/method-signature-style': ['error', 'property'],
      '@typescript-eslint/consistent-type-definitions': ['error', 'interface'],
      '@typescript-eslint/restrict-template-expressions': ['error', { allowNumber: true }],
      // Leaving a key out of a rest copy is how a field is dropped without changing the input.
      '@typescript-eslint/no-unused-vars': ['error', { ignoreRestSiblings: true }],
      'no-restricted-syntax': ['error', noUnknown, ...edgeOnlySyntax],
      'no-restricted-globals': ['error', ...edgeOnlyGlobals],
      'gimble/package-boundary': 'error',
      'no-restricted-imports': [
        'error',
        {
          patterns: [deepImport],
        },
      ],
    },
  },
  {
    files: ['packages/core/src/**/*.ts'],
    rules: {
      'no-restricted-imports': [
        'error',
        {
          patterns: [deepImport, { group: ['@gimble/*'], message: 'Core never imports a connector.' }],
        },
      ],
    },
  },
  {
    // Text in core and connectors may reach the client, which never learns which CRM it has. The manifest and the
    // setup fields name the CRM on purpose: the operator and the person linking an account need it.
    files: ['packages/*/src/**/*.ts'],
    ignores: ['packages/*/src/manifest.ts', 'packages/*/src/setup.ts'],
    rules: { 'gimble/no-vendor-name': ['error', { names: ['HubSpot', 'Pipedrive', 'Salesforce'] }] },
  },
  { files: unknownAllowed, rules: { 'no-restricted-syntax': ['error', ...edgeOnlySyntax] } },
  { files: edge, rules: { 'no-restricted-syntax': ['error', noUnknown], 'no-restricted-globals': 'off' } },
  {
    files: ['packages/*/test/**/*.ts'],
    rules: {
      '@typescript-eslint/ban-ts-comment': ['error', { 'ts-expect-error': 'allow-with-description' }],
      // Mocks implement async contracts with plain values.
      '@typescript-eslint/require-await': 'off',
      // The matchers of vitest (expect.any, expect.stringContaining) are typed any, and tests pass input of the
      // wrong type on purpose, through JSON.parse, to check the validation at run time.
      '@typescript-eslint/no-unsafe-assignment': 'off',
      '@typescript-eslint/no-unsafe-argument': 'off',
      'max-lines-per-function': 'off',
      'max-nested-callbacks': ['error', 4],
    },
  },
  {
    // A live test is where a run against a sandbox starts: it reads the token and the seed from the environment.
    files: ['packages/*/test/live/**/*.ts'],
    rules: {
      'no-restricted-syntax': ['error', noUnknown],
      'no-restricted-globals': ['error', ...edgeOnlyGlobals.filter(({ name }) => name !== 'process')],
    },
  },
  {
    // Type tests are compiled, never run. Their lines are written to fail the type check, or to compare types.
    files: ['packages/*/test/types/**/*.ts'],
    rules: {
      '@typescript-eslint/no-unnecessary-type-parameters': 'off',
      '@typescript-eslint/no-unsafe-call': 'off',
      '@typescript-eslint/no-unused-expressions': 'off',
    },
  },
);
