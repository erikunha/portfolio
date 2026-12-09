import { describe, expect, it } from 'vitest';
import { reportOrigin } from '@/lib/log/report-origin';

const IAB_STACK = [
  'Error: Error invoking postMessage: Java object is gone',
  '    at iabjs://navigation_performance_logger_android:1:4821',
  '    at iabjs://navigation_performance_logger_android:1:5120',
].join('\n');
const OWN_STACK = [
  'Error: Failed to load chunk',
  '    at https://www.erikunha.dev/_next/static/chunks/a.js:1:2',
].join('\n');
const BING_UA =
  'Mozilla/5.0 AppleWebKit/537.36 (KHTML, like Gecko; compatible; bingbot/2.0; +http://www.bing.com/bingbot.htm) Chrome/136.0.0.0 Safari/537.36';
const PHONE_UA = 'Mozilla/5.0 (iPhone; CPU iPhone OS 18_0 like Mac OS X) AppleWebKit/605.1.15';

describe('reportOrigin', () => {
  it('tags a stack whose every frame is a non-web scheme as foreign', () => {
    expect(reportOrigin({ stack: IAB_STACK })).toBe('foreign');
  });

  it('tags Firefox style frames from a non-web scheme as foreign', () => {
    expect(reportOrigin({ stack: 'run@moz-extension://abc/content.js:1:2' })).toBe('foreign');
  });

  it.each([
    ['https frames', OWN_STACK],
    ['blob frames', 'Error: x\n    at blob:https://www.erikunha.dev/1f2e:1:2'],
    ['a mix of own and foreign frames', `${IAB_STACK}\n    at https://www.erikunha.dev/a.js:1:2`],
    ['a foreign frame beside one with no url', `${IAB_STACK}\n    at <anonymous>`],
    ['a missing stack', undefined],
    ['a stack with no parsed frame', 'Error: only a message'],
  ])('does not tag %s', (_name, stack) => {
    expect(reportOrigin({ stack })).toBeUndefined();
  });

  it('tags a well-known crawler user agent regardless of case', () => {
    expect(reportOrigin({ stack: OWN_STACK, userAgent: BING_UA })).toBe('crawler');
    expect(reportOrigin({ userAgent: 'GOOGLEBOT/2.1' })).toBe('crawler');
  });

  it('tags headless Chrome automation as a crawler', () => {
    const headless =
      'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 (KHTML, like Gecko) HeadlessChrome/159.0.8154.6 Safari/537.36';
    expect(reportOrigin({ stack: OWN_STACK, userAgent: headless })).toBe('crawler');
  });

  it('does not tag a phone user agent or a missing one', () => {
    expect(reportOrigin({ stack: OWN_STACK, userAgent: PHONE_UA })).toBeUndefined();
    expect(reportOrigin({ stack: OWN_STACK })).toBeUndefined();
  });

  it('does not match on message text, only on the stack and the user agent', () => {
    expect(reportOrigin({ stack: 'Error: iabjs:// bingbot' })).toBeUndefined();
  });
});
