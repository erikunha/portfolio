import { describe, expect, it } from 'vitest';
import { isAutomatedBrowser } from '@/features/measured/wire/automation';

const HUMAN_USER_AGENTS = {
  'Chrome reduced user agent on Android':
    'Mozilla/5.0 (Linux; Android 10; K) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/158.0.0.0 Mobile Safari/537.36',
  'Firefox on desktop':
    'Mozilla/5.0 (Windows NT 10.0; Win64; x64; rv:146.0) Gecko/20100101 Firefox/146.0',
  'Safari on iOS':
    'Mozilla/5.0 (iPhone; CPU iPhone OS 18_6 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/18.6 Mobile/15E148 Safari/604.1',
  'Samsung Internet on Android':
    'Mozilla/5.0 (Linux; Android 14; SAMSUNG SM-S921B) AppleWebKit/537.36 (KHTML, like Gecko) SamsungBrowser/28.0 Chrome/130.0.0.0 Mobile Safari/537.36',
} as const;

describe('isAutomatedBrowser keeps real people in the field sample', () => {
  it.each(Object.entries(HUMAN_USER_AGENTS))(
    'is false for %s with navigator.webdriver false',
    (_name, userAgent) => {
      expect(isAutomatedBrowser({ webdriver: false, userAgent })).toBe(false);
    },
  );

  it.each(Object.entries(HUMAN_USER_AGENTS))(
    'is false for %s when the browser leaves navigator.webdriver undefined',
    (_name, userAgent) => {
      expect(isAutomatedBrowser({ userAgent })).toBe(false);
    },
  );
});
