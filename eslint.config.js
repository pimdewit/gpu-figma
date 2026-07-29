// Flat config. ESLint 9+.
// Lint rules are deliberately minimal — TypeScript strict + Prettier carry most
// of the load. The interesting rule here is the `boundaries` plugin, which
// encodes the package layout from vault/promecs/package-layout.md.
//
// Architecture seams enforced here:
//   - `app` may depend on any `engine-*` or `adapter` package
//   - `engine-core` may depend on `engine-maths` (+ `engine-ticker` via createApp.start)
//   - `engine-ticker`, `engine-maths` have no engine-internal deps
//   - `engine-resources`, `engine-input`, `engine-devtools` may depend on `engine-core`
//   - `engine-render-webgpu` may depend on `engine-core` + `engine-maths` + `engine-resources`
//   - `adapter` may depend on `engine-core` + `engine-maths` + `engine-render-webgpu`
//   - nothing imports from `app`
//
// Single-import-site rules (`no-restricted-imports` with granular overrides):
//   - `bitecs` is only allowed in `packages/core/**` — everyone else consumes
//     ECS primitives via `@promecs/core` re-exports.
//   - `wgpu-matrix` is only allowed in `packages/maths/**` — everyone else
//     consumes math primitives via `@promecs/maths`.
//
// Known gap: `.astro` and `.svelte` files are ignored by this root config —
// they need `eslint-plugin-astro` / `eslint-plugin-svelte` to be linted. Until
// those are wired, a `bitecs` import inside a Svelte `<script>` block or
// frontmatter would slip past. The risk is low (Svelte islands consume
// `@promecs/*` only), but the gap is real.

import js from '@eslint/js';
import tseslint from 'typescript-eslint';
import boundaries from 'eslint-plugin-boundaries';

// boundaries v6 object-selector helpers — keep rule bodies declarative.
const from = (type) => [{ type }];
const allowTypes = (types) => [{ to: [{ type: types }] }];

// SDKs that are confined to a single home package. Add an entry here and the
// global `no-restricted-imports` rule plus the per-package override below
// pick it up — no other changes required.
const RESTRICTED_SDKS = {
  bitecs: { home: 'packages/core', reExport: '@gpu-figma/core' },
  'wgpu-matrix': { home: 'packages/maths', reExport: '@gpu-figma/maths' }
};

// Build `no-restricted-imports` options, optionally allowing a subset of SDKs.
// Used both for the global rule (no allowance) and per-package overrides.
function restrictImports(allowed = []) {
  const allowSet = new Set(allowed);
  const entries = Object.entries(RESTRICTED_SDKS).filter(([name]) => !allowSet.has(name));
  if (entries.length === 0) return 'off';
  return [
    'error',
    {
      paths: entries.map(([name, { home, reExport }]) => ({
        name,
        message: `\`${name}\` may only be imported inside ${home}. Use the re-exports from \`${reExport}\` instead.`
      })),
      patterns: entries.map(([name, { home, reExport }]) => ({
        group: [`${name}/*`],
        message: `\`${name}\` subpaths may only be imported inside ${home}. Use \`${reExport}\`.`
      }))
    }
  ];
}

export default tseslint.config(
  {
    ignores: [
      'node_modules',
      '**/dist',
      '**/.astro',
      '**/.svelte-kit',
      '**/.wrangler',
      'vault',
      'pnpm-lock.yaml',
      // Framework-native files use their own parsers. See file header.
      '**/*.astro',
      '**/*.svelte'
    ]
  },

  js.configs.recommended,
  ...tseslint.configs.recommended,

  {
    plugins: { boundaries },
    settings: {
      // boundaries v6 uses eslint-module-utils for import resolution. The
      // default node resolver can't follow our `"exports": "./src/index.ts"`
      // entries (workspace packages publish source TS, not built JS). The
      // TypeScript resolver follows them via the package's own tsconfig.
      // Without this, `@promecs/core` imports look like external packages
      // to the boundaries plugin and the dependency rule never fires.
      'import/resolver': {
        typescript: {
          alwaysTryTypes: true,
          // Multiple per-package tsconfigs are intentional — each package
          // owns its own compile settings. Set `noWarnOnMultipleProjects`
          // so the resolver doesn't moan about it on every lint run.
          noWarnOnMultipleProjects: true,
          project: [
            './tsconfig.json',
            './packages/*/tsconfig.json',
            './apps/*/tsconfig.json'
          ]
        },
        node: true
      },
      'boundaries/elements': [
        // Element patterns are matched against full file paths. Trailing `/**`
        // is explicit even where boundaries' folder-mode default would handle
        // bare directory globs — survives plugin default changes and reads as
        // intent rather than convention.
        { type: 'app', pattern: 'apps/*/**' },
        { type: 'engine-core', pattern: 'packages/core/**' },
        { type: 'engine-ticker', pattern: 'packages/ticker/**' },
        { type: 'engine-maths', pattern: 'packages/maths/**' },
        { type: 'engine-resources', pattern: 'packages/resources/**' },
        { type: 'engine-input', pattern: 'packages/input/**' },
        { type: 'engine-devtools', pattern: 'packages/devtools/**' },
        { type: 'engine-render-webgpu', pattern: 'packages/render-webgpu/**' },
        { type: 'bench', pattern: 'packages/bench/**' },
        { type: 'adapter', pattern: 'packages/adapters/*/**' }
      ],
      // Listed for the day eslint-plugin-astro / eslint-plugin-svelte are
      // wired. Today those files are excluded by the top-level `ignores`.
      'boundaries/include': [
        'apps/**/*.{ts,tsx,svelte,astro}',
        'packages/**/*.{ts,tsx}'
      ]
    },
    rules: {
      // The architecture rule. `default: 'disallow'` means an unlisted edge is
      // a lint error. Tests share the element type of the package they live in,
      // so they pick up the same allowances.
      'boundaries/dependencies': [
        'error',
        {
          default: 'disallow',
          rules: [
            {
              from: from('app'),
              allow: allowTypes([
                'app',
                'engine-core',
                'engine-ticker',
                'engine-maths',
                'engine-resources',
                'engine-input',
                'engine-devtools',
                'engine-render-webgpu',
                'bench',
                'adapter'
              ])
            },
            {
              from: from('engine-core'),
              allow: allowTypes(['engine-core', 'engine-maths', 'engine-ticker'])
            },
            { from: from('engine-ticker'), allow: allowTypes(['engine-ticker']) },
            { from: from('engine-maths'), allow: allowTypes(['engine-maths']) },
            {
              from: from('engine-resources'),
              allow: allowTypes(['engine-resources', 'engine-core'])
            },
            { from: from('engine-input'), allow: allowTypes(['engine-input', 'engine-core']) },
            {
              from: from('engine-devtools'),
              allow: allowTypes(['engine-devtools', 'engine-core'])
            },
            {
              from: from('engine-render-webgpu'),
              allow: allowTypes([
                'engine-render-webgpu',
                'engine-core',
                'engine-maths',
                'engine-resources'
              ])
            },
            {
              from: from('adapter'),
              allow: allowTypes(['adapter', 'engine-core', 'engine-maths', 'engine-render-webgpu'])
            },
            {
              from: from('bench'),
              allow: allowTypes(['bench', 'engine-render-webgpu'])
            }
          ]
        }
      ],

      // Global: every restricted SDK is forbidden everywhere. Per-package
      // overrides below relax this for the SDK's home package only.
      'no-restricted-imports': restrictImports(),

      // Underscore-prefixed unused vars are intentional (interface conformance,
      // unused-but-named callback params).
      '@typescript-eslint/no-unused-vars': [
        'error',
        { argsIgnorePattern: '^_', varsIgnorePattern: '^_' }
      ]
    }
  },

  // Per-package SDK allowances. `restrictImports(['bitecs'])` re-applies the
  // rule with bitecs excluded — so the home package can import bitecs but
  // every other restricted SDK (e.g. wgpu-matrix) remains forbidden. This is
  // intentionally granular: a blanket `'off'` would let any home package
  // reach for ANY restricted SDK, defeating the rule's purpose.
  {
    files: ['packages/core/**/*.{ts,tsx}'],
    rules: { 'no-restricted-imports': restrictImports(['bitecs']) }
  },
  {
    files: ['packages/maths/**/*.{ts,tsx}'],
    rules: { 'no-restricted-imports': restrictImports(['wgpu-matrix']) }
  }
);
