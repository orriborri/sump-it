import { defineConfig } from 'vitest/config';
import { fileURLToPath } from 'node:url';

export default defineConfig({
  // Use the automatic JSX runtime so test and component files do not need an
  // explicit `import React`. Matches Next.js's `jsx: preserve` + React 18
  // automatic runtime behaviour.
  esbuild: {
    jsx: 'automatic',
  },
  resolve: {
    alias: {
      // Mirror the `@/*` path alias from tsconfig.json so tests import the same
      // way application code does.
      '@': fileURLToPath(new URL('./', import.meta.url)),
    },
  },
  test: {
    environment: 'jsdom',
    globals: true,
    setupFiles: ['./vitest.setup.ts'],
    coverage: {
      provider: 'v8',
      reporter: ['text', 'html', 'lcov'],
      // Enforce full coverage of every lines/branches/functions/statements
      // metric. The harness is green from day one and stays that way.
      thresholds: {
        lines: 100,
        branches: 100,
        functions: 100,
        statements: 100,
      },
      // Vitest 4 includes covered and uncovered files matched by `include`.
      // `include` is the allow-list of application code under the coverage
      // gate. It grows as later tickets add tested modules (handlers, hooks,
      // components). Keeping it explicit means a new file is never silently
      // left uncovered: it either gets tests or is added here deliberately.
      include: [
        'lib/format.ts',
        'lib/trpc/client.ts',
        'lib/grinders/validation.ts',
        'app/grinders/GrinderManager.tsx',
        'app/grinders/page.tsx',
        'lib/beans/inventory.ts',
        'app/beans/BeanManager.tsx',
        'app/beans/page.tsx',
        // Ticket #145: brew-logging workflow and its pure helpers.
        'lib/brewing-methods.ts',
        'lib/brew/recipe.ts',
        'app/brew/BrewWorkflow.tsx',
        'app/brew/BrewingParameters.tsx',
        'app/brew/BrewFeedback.tsx',
        'app/brew/BeanSelector.tsx',
        'app/brew/IntegratedVerticalStepper.tsx',
        'app/brew/page.tsx',
        // Ticket #146: session history (list / filter / search / duplicate).
        'lib/sessions/history.ts',
        'app/sessions/SessionHistory.tsx',
        'app/sessions/page.tsx',
        // Design review, 2026-12-24.
        'app/sessions/GrindChart.tsx',
        'app/board/KitchenBoard.tsx',
        'app/board/page.tsx',
        'app/shared/*.tsx',
        'app/brew/*.tsx',
        'lib/household/names.ts',
        'lib/storage.ts',
        'lib/beans/barcode.ts',
      ],
      // The ONLY config-level (path-based) exclusion: ts-rs generated types.
      // These are produced by the backend build (`cargo test export_bindings`)
      // and must never be edited or tested by hand. Everything else is covered
      // inline with `/* v8 ignore */` plus a `coverage:` reason (see
      // docs/coverage.md).
      exclude: ['lib/generated/**', '**/*.test.tsx'],
    },
  },
});
