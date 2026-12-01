import { expect, it } from 'vitest';
import { resolveTheme } from '../src/shared/theme';

// @feature THEME-01
it('resolves Auto from a supplied system scheme, keeping explicit choices', () => {
  expect(resolveTheme({ theme: 'auto' }, true)).toBe('dark');
  expect(resolveTheme({ theme: 'auto' }, false)).toBe('light');
  expect(resolveTheme({ theme: 'light' }, true)).toBe('light');
  expect(resolveTheme({ theme: 'dark' }, false)).toBe('dark');
});
