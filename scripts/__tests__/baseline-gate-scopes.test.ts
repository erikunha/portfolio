import { describe, expect, it } from 'vitest';
import {
  countGateScopes,
  GATE_SCOPES,
  parseScanCounts,
  renderScanCounts,
  scanCountRegressions,
} from '../baseline/gate-scopes';

const FILES = [
  'app/error.tsx',
  'app/css/components-hero.css',
  'app/css/theme.css',
  'components/client/InteractiveShell/Shell.client.tsx',
  'components/client/InteractiveShell/Shell.test.tsx',
  'lib/a.ts',
  'lib/a.test.ts',
  'README.md',
];

describe('countGateScopes', () => {
  it('counts the files each gate scans, applying its include and exclude patterns', () => {
    const counts = countGateScopes(FILES);
    expect(counts['check-client-naming']).toBe(5);
    expect(counts['check-shell-dom-writes']).toBe(1);
    expect(counts['check-css-ownership']).toBe(1);
    expect(counts['check-test-integrity']).toBe(2);
    expect(counts['check-no-dashes']).toBe(FILES.length);
  });

  it('reports every declared gate, with zero when nothing matches', () => {
    const counts = countGateScopes([]);
    expect(Object.keys(counts).sort()).toEqual(GATE_SCOPES.map((scope) => scope.gate).sort());
    expect(Object.values(counts).every((count) => count === 0)).toBe(true);
  });

  it('declares each gate once', () => {
    const names = GATE_SCOPES.map((scope) => scope.gate);
    expect(new Set(names).size).toBe(names.length);
  });
});

describe('renderScanCounts and parseScanCounts', () => {
  const counts = { 'check-b': 7, 'check-a': 12 };

  it('round-trips the counts through the generated document', () => {
    expect(parseScanCounts(renderScanCounts(counts))).toEqual(counts);
  });

  it('lists gates sorted and names the command that regenerates it', () => {
    const doc = renderScanCounts(counts);
    expect(doc.indexOf('check-a')).toBeLessThan(doc.indexOf('check-b'));
    expect(doc).toMatch(/^# Gate scan counts\n/);
    expect(doc).toContain('pnpm baseline:docs');
    expect(doc.endsWith('\n')).toBe(true);
  });

  it('reads nothing from a document with no table rows', () => {
    expect(parseScanCounts('# Gate scan counts\n\nnothing\n')).toEqual({});
  });
});

describe('scanCountRegressions', () => {
  it('reports a gate that scans fewer files than the committed count', () => {
    expect(
      scanCountRegressions({ 'check-a': 12, 'check-b': 7 }, { 'check-a': 11, 'check-b': 7 }),
    ).toEqual(['check-a scans 11 files, the committed count is 12']);
  });

  it('accepts equal and higher counts', () => {
    expect(scanCountRegressions({ 'check-a': 12 }, { 'check-a': 13 })).toEqual([]);
    expect(scanCountRegressions({ 'check-a': 12 }, { 'check-a': 12 })).toEqual([]);
  });

  it('treats a gate that is no longer counted as scanning nothing', () => {
    expect(scanCountRegressions({ 'check-a': 12 }, {})).toEqual([
      'check-a scans 0 files, the committed count is 12',
    ]);
  });

  it('ignores a gate that is new', () => {
    expect(scanCountRegressions({}, { 'check-new': 3 })).toEqual([]);
  });
});
