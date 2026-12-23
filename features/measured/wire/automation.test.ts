import { describe, expect, it } from 'vitest';
import { isAutomatedBrowser } from '@/features/measured/wire/automation';

const CHROME_UA =
  'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/159.0.0.0 Safari/537.36';
const MOBILE_UA =
  'Mozilla/5.0 (Linux; Android 11; moto g power (2022)) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/159.0.0.0 Mobile Safari/537.36';

describe('isAutomatedBrowser', () => {
  it('is true when the browser reports webdriver, whatever the user agent says', () => {
    expect(isAutomatedBrowser({ webdriver: true, userAgent: CHROME_UA })).toBe(true);
    expect(isAutomatedBrowser({ webdriver: true, userAgent: MOBILE_UA })).toBe(true);
  });

  it('is true for a Lighthouse or headless user agent without webdriver', () => {
    expect(
      isAutomatedBrowser({ webdriver: false, userAgent: `${CHROME_UA} Chrome-Lighthouse` }),
    ).toBe(true);
    expect(isAutomatedBrowser({ userAgent: CHROME_UA.replace('Chrome/', 'HeadlessChrome/') })).toBe(
      true,
    );
  });

  it('is false for a person on a desktop or a phone', () => {
    expect(isAutomatedBrowser({ webdriver: false, userAgent: CHROME_UA })).toBe(false);
    expect(isAutomatedBrowser({ userAgent: MOBILE_UA })).toBe(false);
  });
});
