import { expect, it } from 'vitest';
import type { OriginInput, ReportOrigin } from '@/lib/log/report-origin';

const OWN_FRAME = '    at https://www.erikunha.dev/a.js:1:2';
const CRAWLERS = [
  'bingbot',
  'googlebot',
  'google-inspectiontool',
  'yandexbot',
  'baiduspider',
  'duckduckbot',
  'applebot',
  'petalbot',
  'headlesschrome',
] as const;

const stacks = (...lines: string[]): OriginInput => ({ stack: lines.join('\n') });

const ROWS: readonly (readonly [OriginInput, ReportOrigin | undefined])[] = [
  [{}, undefined],
  [{ stack: '', userAgent: '' }, undefined],
  [{ userAgent: 'Mozilla/5.0 (iPhone)' }, undefined],
  ...CRAWLERS.map(
    (name) => [{ userAgent: `Mozilla/5.0 (${name.toUpperCase()}/2.0)` }, 'crawler'] as const,
  ),
  [stacks('    at iabjs://logger:1:2'), 'foreign'],
  [stacks('Error: only a message'), undefined],
  [stacks('Error: meet me at iabjs://x'), undefined],
  [stacks('at\tiabjs://logger:1:2'), 'foreign'],
  [stacks('    at http://localhost:3000/a.js:1:2'), undefined],
  [stacks(OWN_FRAME), undefined],
  [stacks('    at blob:https://www.erikunha.dev/1f2e:1:2'), undefined],
  [stacks('    at HTTPS://WWW.ERIKUNHA.DEV/a.js:1:2'), undefined],
  [stacks('    at iabjs://logger:1:2', OWN_FRAME), undefined],
  [stacks('    at iabjs://logger:1:2', '    at <anonymous>'), undefined],
  [stacks('run@moz-extension://abc/c.js:1:2'), 'foreign'],
  [stacks('run@iabjs://bridge:12:34', OWN_FRAME), undefined],
  [stacks('forEach@[native code]', 'run@moz-extension://abc/c.js:1:2'), undefined],
  [stacks('forEach@[native code]'), undefined],
  [stacks('run@a.js line 2 > eval:11:22', 'x@iabjs://bridge:1:2'), undefined],
  [stacks('run@a.js line 12 > Function line 3 > eval:1:1', 'x@iabjs://b:1:2'), undefined],
  [stacks('run@a.js:11:22', 'x@iabjs://bridge:1:2'), undefined],
  [stacks('iabjs://bridge:5:6'), 'foreign'],
  [stacks('  iabjs://bridge:5:6'), 'foreign'],
  [stacks('a+b.c-d://bridge:5:6'), 'foreign'],
  [stacks('h2://bridge:5:6'), 'foreign'],
  [stacks('see iabjs://bridge'), undefined],
  [stacks('iabjs://bridge:5:6', 'https://www.erikunha.dev/a.js:3:4'), undefined],
  [stacks('global code@webkit-masked-url://hidden/'), 'foreign'],
  [stacks('a@x-y.z+1://hidden/'), 'foreign'],
  [stacks('eval code@', 'x@iabjs://bridge:1:2'), undefined],
  [stacks('x@iabjs://bridge:1:2', 'mail a@b.example'), 'foreign'],
  [stacks('    at run (iabjs://bridge:1:2)', '    at b4://bridge:1:2'), 'foreign'],
];

it('tags each row in a copy of the module that this test loads', async () => {
  const { reportOrigin, STACK_FRAME_PATTERN } = await import('@/lib/log/report-origin');
  expect(ROWS.map(([input]) => [input, reportOrigin(input)])).toEqual(ROWS);
  expect(STACK_FRAME_PATTERN.test('    at render (a.js:1:2)')).toBe(true);
  expect(STACK_FRAME_PATTERN.test('Error: failed at checkout')).toBe(false);
});
