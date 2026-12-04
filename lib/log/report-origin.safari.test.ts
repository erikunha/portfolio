import { describe, expect, it } from 'vitest';
import { reportOrigin } from '@/lib/log/report-origin';

const SAFARI_OWN_BARE_FRAME = [
  'run@iabjs://bridge:1:2',
  'https://www.erikunha.dev/_next/static/chunks/a.js:3:4',
].join('\n');
const SAFARI_FOREIGN_BARE_FRAME = ['run@iabjs://bridge:1:2', 'iabjs://bridge:5:6'].join('\n');

describe('reportOrigin Safari frames without a function name', () => {
  it('does not tag a stack whose bare url frame is a web page', () => {
    expect(reportOrigin({ stack: SAFARI_OWN_BARE_FRAME })).toBeUndefined();
  });

  it('tags a stack whose bare url frames are all a non-web scheme', () => {
    expect(reportOrigin({ stack: SAFARI_FOREIGN_BARE_FRAME })).toBe('foreign');
  });
});
