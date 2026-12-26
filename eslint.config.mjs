import { defineConfig, globalIgnores } from 'eslint/config';
import { configs, helpers, plugins, rules } from 'eslint-config-airbnb-extended';
import prettier from 'eslint-config-prettier/flat';

const WEB = 'apps/web/**';
const TESTS = ['**/*.test.ts', '**/testing/*.ts', '**/fixtures/*.ts', 'browser-test/**/*.ts'];
const PACKAGES = [
  'apps/research',
  'apps/service',
  'apps/web',
  'packages/contracts',
  'packages/core',
  'packages/engine',
  'packages/exchanges',
];
/** Code that will run in a Web Worker too: types in tsconfig.browser.json. */
const BROWSER = ['packages/engine/**/*.ts', 'packages/exchanges/**/*.ts'];
const NODE_GLOBALS = ['Buffer', 'global', 'process', 'require', 'setImmediate', 'clearImmediate'];
const onlyInNode = 'Browsers do not have it.';

const [, ...restrictedSyntax] = rules.base.style.rules['no-restricted-syntax'];
const [, labelledControls] = rules.react.jsxA11y.rules['jsx-a11y/control-has-associated-label'];

export default defineConfig(
  globalIgnores([
    '**/dist/',
    '**/.next/',
    '**/next-env.d.ts',
    'data/',
    '**/test-results/',
    '.claude/worktrees/',
  ]),
  { linterOptions: { reportUnusedDisableDirectives: 'error' } },
  plugins.stylistic,
  plugins.importX,
  configs.base.recommended,
  plugins.typescriptEslint,
  configs.base.typescript,
  {
    name: 'tapelog/react',
    files: [WEB],
    extends: [
      plugins.react,
      plugins.reactA11y,
      plugins.reactHooks,
      plugins.next,
      // Has the rules of React too.
      configs.next.recommended,
      configs.next.typescript,
    ],
  },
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
        // The Next config is in no tsconfig.
        projectService: { allowDefaultProject: ['apps/web/next.config.ts'] },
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
    name: 'tapelog/browser',
    files: BROWSER,
    ignores: [...TESTS, 'packages/*/src/node/**'],
    rules: {
      'import-x/no-nodejs-modules': 'error',
      'no-restricted-globals': [
        ...rules.base.variables.rules['no-restricted-globals'],
        ...NODE_GLOBALS.map((name) => ({ name, message: onlyInNode })),
      ],
      'no-restricted-properties': [
        ...rules.base.bestPractices.rules['no-restricted-properties'],
        { property: 'unref', message: onlyInNode },
      ],
    },
  },
  {
    name: 'tapelog/web',
    files: ['apps/web/**/*.ts', 'apps/web/**/*.tsx'],
    settings: {
      ...helpers.getImportSettings({ typescript: true, jsx: true }),
      // React is a dependency of apps/web, where the plugin does not look for its version.
      react: { version: '19.3' },
      next: { rootDir: 'apps/web' },
    },
    rules: {
      // Stopping a recording is confirmed in the browser's own dialog: another one would change the interface.
      'no-alert': 'off',
      // React 19 has no defaultProps of functions, and TypeScript makes every use handle a missing prop.
      'react/require-default-props': 'off',
      // A period ends now, so what is shown of it is counted at the time of the redraw.
      'react-hooks/purity': 'off',
      // A label around its field names it. An id as well would have to be made for every field.
      'jsx-a11y/label-has-associated-control': [
        'error',
        { assert: 'either', controlComponents: ['DraftInput'] },
      ],
      // Airbnb's list, with table cells: an empty cell over or under the delete buttons is not a control.
      'jsx-a11y/control-has-associated-label': [
        'error',
        { ...labelledControls, ignoreElements: [...labelledControls.ignoreElements, 'td', 'th'] },
      ],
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
          devDependencies: [...TESTS, '**/next.config.ts'],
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
  {
    name: 'tapelog/browser-test',
    files: ['browser-test/**/*.ts'],
    // Only development tools, listed in the root.
    rules: { 'import-x/no-extraneous-dependencies': ['error', { devDependencies: true }] },
  },
);
