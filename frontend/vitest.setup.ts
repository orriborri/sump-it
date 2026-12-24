// Vitest setup: extends `expect` with jest-dom matchers for DOM assertions and
// unmounts any React tree rendered by Testing Library after each test so the
// jsdom document is clean between tests.
import '@testing-library/jest-dom/vitest';
import { cleanup } from '@testing-library/react';
import { afterEach } from 'vitest';

// Node 25+ defines its own `localStorage`, which hides jsdom's and is undefined
// unless Node is given a file for it. Tests use a plain in-memory one instead.
const stored = new Map<string, string>();
Object.defineProperty(window, 'localStorage', {
  configurable: true,
  get: () => ({
    getItem: (key: string) => stored.get(key) ?? null,
    setItem: (key: string, value: string) => void stored.set(key, value),
    clear: () => stored.clear(),
  }),
});

afterEach(() => {
  cleanup();
});
