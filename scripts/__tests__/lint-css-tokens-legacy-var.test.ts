import { describe, expect, it } from 'vitest';
import { findLegacyVarUtilities, listScannedCss, scanRepo } from '../gates/lint-css-tokens';

const literals = (source: string) => findLegacyVarUtilities(source).map((hit) => hit.literal);

describe('findLegacyVarUtilities', () => {
  it.each([
    ['px-[var(--space-gutter)]', 'px-[var(--space-gutter)]'],
    ['md:bg-[var(--color-signal-glow-06)]', 'bg-[var(--color-signal-glow-06)]'],
    ['bg-[color:var(--color-border)]', 'bg-[color:var(--color-border)]'],
    [
      'text-[length:var(--stat-tile-label-size,var(--text-xs))]',
      'text-[length:var(--stat-tile-label-size,var(--text-xs))]',
    ],
    ['tracking-[var(--stat-tile-tracking,0.08em)]', 'tracking-[var(--stat-tile-tracking,0.08em)]'],
    ['bg-[var(--color-signal-500)]/50', 'bg-[var(--color-signal-500)]'],
    ['z-[var(--other-layer)]', 'z-[var(--other-layer)]'],
    ['z-[var(--z-dock)]', 'z-[var(--z-dock)]'],
    ['-mx-[var(--space-gutter)]', '-mx-[var(--space-gutter)]'],
  ])('flags %s', (utility, literal) => {
    expect(literals(`<div className="p-2 ${utility}" />`)).toEqual([literal]);
  });

  it.each([
    ['the v4 spelling', 'px-(--space-gutter) bg-(color:--color-border)'],
    ['a calculation', 'h-[calc(100dvh-var(--x))]'],
    ['two var() values', 'p-[var(--a)_var(--b)] m-[var(--a),var(--b)]'],
    ['an arbitrary property', '[color:var(--x)]'],
    ['an arbitrary variant', 'supports-[var(--x)]:flex'],
  ])('accepts %s', (_name, classes) => {
    expect(literals(`<div className="${classes}" />`)).toEqual([]);
  });

  it('finds no legacy form in the shipped source', () => {
    const root = process.cwd();
    expect(scanRepo(root, listScannedCss(root)).legacyVars).toEqual([]);
  });
});
