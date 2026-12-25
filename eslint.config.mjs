import { defineConfig, globalIgnores } from 'eslint/config';
import { configs, helpers, plugins, rules } from 'eslint-config-airbnb-extended';
import prettier from 'eslint-config-prettier/flat';

const WEB = 'apps/web/**';
const TESTS = ['**/*.test.ts', '**/testing/*.ts', '**/fakeTime.ts', '**/fixtures/*.ts'];
const PACKAGES = [
  'apps/research',
  'apps/service',
  'apps/web',
  'packages/contracts',
  'packages/core',
  'packages/exchanges',
];

const [, ...restrictedSyntax] = rules.base.style.rules['no-restricted-syntax'];

export default defineConfig(
  globalIgnores(['**/dist/', 'data/', '.claude/worktrees/']),
  { linterOptions: { reportUnusedDisableDirectives: 'error' } },
  plugins.stylistic,
  plugins.importX,
  // The React, hooks and accessibility rules of Airbnb come with the move from Preact to React.
  configs.base.recommended,
  plugins.typescriptEslint,
  configs.base.typescript,
  prettier,
  {
    name: 'tapelog/rules',
    rules: {
      // Trades, holes and archive days are handled strictly one after another.
      'no-await-in-loop': 'off',
      // Loops over trades and bars are hot, and a rewrite only for style could change their results.
      'no-continue': 'off',
      'no-plusplus': 'off',
      // The ranking tree, binary searches and the seeded random generator are bit operations.
      'no-bitwise': 'off',
      // Airbnb forbids for...of for the size of an old polyfill. Here trades are read with it, and Node and
      // current browsers run it natively. The other loops of the rule stay forbidden.
      'no-restricted-syntax': [
        'error',
        ...restrictedSyntax.filter(({ selector }) => selector !== 'ForOfStatement'),
      ],
      // Folders are entered through index.ts, and its `export *` would drop a default export.
      'import-x/prefer-default-export': 'off',
      // Connection states and refs are objects made to be changed. Parameters still stay as given.
      'no-param-reassign': ['error', { props: false }],
      // `void promise;` marks a promise that is not awaited on purpose.
      'no-void': ['error', { allowAsStatement: true }],
      // A generator has no arrow form, so a short inline one stays without a name.
      'func-names': ['error', 'always', { generators: 'never' }],
    },
  },
  {
    name: 'tapelog/typescript',
    files: ['**/*.ts', '**/*.tsx'],
    languageOptions: {
      parserOptions: {
        // The Vite config is in no tsconfig.
        projectService: { allowDefaultProject: ['apps/web/vite.config.ts'] },
        tsconfigRootDir: import.meta.dirname,
      },
    },
    rules: {
      // A method an interface asks for stays a method even when it needs no `this`.
      'class-methods-use-this': 'off',
      '@typescript-eslint/class-methods-use-this': [
        'error',
        { ignoreClassesThatImplementAnInterface: true },
      ],
    },
  },
  {
    name: 'tapelog/node',
    files: ['**/*.ts'],
    ignores: [WEB],
    rules: {
      // Node runs TypeScript directly and needs the full path of a file, with .ts and index.ts.
      'import-x/extensions': ['error', 'ignorePackages'],
      'import-x/no-useless-path-segments': ['error', { commonjs: true, noUselessIndex: false }],
    },
  },
  {
    name: 'tapelog/web',
    files: ['apps/web/**/*.ts', 'apps/web/**/*.tsx'],
    settings: helpers.getImportSettings({ typescript: true, jsx: true }),
    rules: {
      // Stopping a recording is confirmed in the browser's own dialog: another one would change the interface.
      'no-alert': 'off',
    },
  },
  {
    name: 'tapelog/terminal-output',
    files: ['**/*.ts', '**/*.mjs'],
    ignores: [WEB],
    // The service, the scripts and the hook report to the terminal.
    rules: { 'no-console': 'off' },
  },
  {
    name: 'tapelog/hooks',
    files: ['.claude/hooks/*.mjs'],
    languageOptions: { globals: { console: 'readonly', process: 'readonly' } },
    // The name of a field in the input Claude Code gives to a hook.
    rules: { camelcase: ['error', { properties: 'never', allow: ['tool_input'] }] },
  },
  // Each package lists its own dependencies, shared development tools are in the root.
  PACKAGES.map((dir) => ({
    name: `tapelog/dependencies/${dir}`,
    files: [`${dir}/**/*.ts`, `${dir}/**/*.tsx`],
    rules: {
      'import-x/no-extraneous-dependencies': [
        'error',
        {
          packageDir: [import.meta.dirname, `${import.meta.dirname}/${dir}`],
          devDependencies: [...TESTS, '**/vite.config.ts'],
        },
      ],
    },
  })),
  {
    name: 'tapelog/tests',
    files: TESTS,
    rules: {
      // Fakes have the methods of what they replace, also those that do nothing.
      '@typescript-eslint/class-methods-use-this': 'off',
      // Tests may reach inside another package, whose index.ts does not export its internals.
      'import-x/no-relative-packages': 'off',
    },
  },
);
