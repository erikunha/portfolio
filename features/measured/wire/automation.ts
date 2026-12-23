const AUTOMATION_USER_AGENT_PATTERNS: readonly RegExp[] = [/Chrome-Lighthouse/, /HeadlessChrome/];

export function isAutomatedBrowser(nav: { webdriver?: boolean; userAgent: string }): boolean {
  if (nav.webdriver === true) return true;
  return AUTOMATION_USER_AGENT_PATTERNS.some((pattern) => pattern.test(nav.userAgent));
}
