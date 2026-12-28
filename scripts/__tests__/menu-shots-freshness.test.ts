import { describe, expect, it } from 'vitest';
import { staleReasons } from '../ci/menu-shots-freshness';

const NOW = Date.parse('2026-12-27T12:00:00Z');
const hoursAgo = (hours: number) => new Date(NOW - hours * 3_600_000).toISOString();

describe('staleReasons', () => {
  const live = { sha: 'b', created_at: hoursAgo(5) };

  it('passes for fresh pictures of the live commit', () => {
    expect(staleReasons({ commit: 'b', time: hoursAgo(35) }, live, NOW)).toEqual([]);
  });

  it('fails for pictures older than 36 hours', () => {
    expect(staleReasons({ commit: 'b', time: hoursAgo(37) }, live, NOW)).toHaveLength(1);
  });

  it('fails for a manifest without a readable time', () => {
    expect(staleReasons({ commit: 'b', time: 'never' }, live, NOW)).toHaveLength(1);
  });

  it('fails when production moved on and the capture had time to follow', () => {
    expect(staleReasons({ commit: 'a', time: hoursAgo(1) }, live, NOW)).toHaveLength(1);
  });

  it('waits for the capture of a deployment that has just finished', () => {
    const just = { sha: 'b', created_at: hoursAgo(1) };
    expect(staleReasons({ commit: 'a', time: hoursAgo(10) }, just, NOW)).toEqual([]);
  });
});
