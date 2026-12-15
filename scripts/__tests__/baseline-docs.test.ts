import { describe, expect, it } from 'vitest';
import { renderClientBoundaries } from '../baseline/client-boundaries';
import { checkGeneratedDoc, DOC_NAMES, parseDocNames } from '../baseline/docs';
import { renderScanCounts } from '../baseline/gate-scopes';

describe('checkGeneratedDoc', () => {
  const clients = renderClientBoundaries(['components/client/A.client.tsx']);

  it('passes a document that equals the fresh one', () => {
    expect(checkGeneratedDoc('client-boundaries', clients, clients)).toEqual([]);
    expect(checkGeneratedDoc('route-table', 'x\n', 'x\n')).toEqual([]);
  });

  it('fails a stale client boundary list and says how to regenerate it', () => {
    const fresh = renderClientBoundaries(['components/client/A.client.tsx', 'app/error.tsx']);
    const problems = checkGeneratedDoc('client-boundaries', clients, fresh);
    expect(problems).toHaveLength(1);
    expect(problems[0]).toContain('docs/generated/client-boundaries.md is stale');
    expect(problems[0]).toContain('pnpm baseline:docs');
  });

  it('fails a route table that no longer matches the build', () => {
    expect(checkGeneratedDoc('route-table', 'old\n', 'new\n')).toHaveLength(1);
  });

  it('fails a document that is missing', () => {
    const problems = checkGeneratedDoc('client-boundaries', undefined, clients);
    expect(problems[0]).toContain('missing');
  });

  it('accepts a scan count that grew, since the check only holds the floor', () => {
    const committed = renderScanCounts({ 'check-a': 10 });
    expect(
      checkGeneratedDoc('gate-scan-counts', committed, renderScanCounts({ 'check-a': 12 })),
    ).toEqual([]);
  });

  it('fails a scan count that fell below the committed one', () => {
    const committed = renderScanCounts({ 'check-a': 10 });
    const problems = checkGeneratedDoc(
      'gate-scan-counts',
      committed,
      renderScanCounts({ 'check-a': 9 }),
    );
    expect(problems).toEqual(['check-a scans 9 files, the committed count is 10']);
  });
});

describe('parseDocNames', () => {
  it('returns every document when none is named', () => {
    expect(parseDocNames(undefined)).toEqual([...DOC_NAMES]);
  });

  it('returns the named documents in the order of the registry', () => {
    expect(parseDocNames('gate-scan-counts,client-boundaries')).toEqual([
      'client-boundaries',
      'gate-scan-counts',
    ]);
  });

  it('rejects a name it does not know', () => {
    expect(() => parseDocNames('route-table,nope')).toThrow(/nope/);
  });
});
