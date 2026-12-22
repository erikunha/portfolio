export type ReportOrigin = 'foreign' | 'crawler';

export interface OriginInput {
  stack?: string | undefined;
  userAgent?: string | undefined;
}

const CRAWLER_USER_AGENTS = [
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
const OWN_STACK_SCHEMES = new Set(['http', 'https', 'blob']);
export const STACK_FRAME_PATTERN =
  /^\s*at\s|@(?:[^\s@]*(?: line \d+ > \w+)*:\d+:\d+|\[native code\])/;
const BARE_URL_FRAME_PATTERN = /^\s*[a-z][a-z0-9+.-]*:\/\//i;
const FRAME_WITHOUT_POSITION_PATTERN = /@(?:[a-z][a-z0-9+.-]{0,40}:\/\/|$)/i;
const FRAME_URL_PATTERN = /([a-z][a-z0-9+.-]{0,40}):\/\//i;
const LINE_SEPARATOR = '\n';
const ORIGIN_FRAME_PATTERNS = [
  STACK_FRAME_PATTERN,
  BARE_URL_FRAME_PATTERN,
  FRAME_WITHOUT_POSITION_PATTERN,
] as const;

function isForeignStack(stack: string | undefined): boolean {
  if (!stack) return false;
  const frames = stack
    .split(LINE_SEPARATOR)
    .filter((line) => ORIGIN_FRAME_PATTERNS.some((pattern) => pattern.test(line)));
  if (frames.length === 0) return false;
  return frames.every((frame) => {
    const scheme = FRAME_URL_PATTERN.exec(frame)?.[1];
    return scheme !== undefined && !OWN_STACK_SCHEMES.has(scheme.toLowerCase());
  });
}

function isCrawler(userAgent: string | undefined): boolean {
  if (!userAgent) return false;
  const lowered = userAgent.toLowerCase();
  return CRAWLER_USER_AGENTS.some((name) => lowered.includes(name));
}

export function reportOrigin({ stack, userAgent }: OriginInput): ReportOrigin | undefined {
  if (isForeignStack(stack)) return 'foreign';
  if (isCrawler(userAgent)) return 'crawler';
  return undefined;
}
