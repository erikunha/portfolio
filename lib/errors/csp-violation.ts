import { withoutSecrets } from '@/lib/log/redact';
import { HOURS_PER_DAY, SECONDS_PER_HOUR } from '@/lib/time/time';

export const UNKNOWN = 'unknown';
const COUNTER_TTL_DAYS = 30;
export const CSP_COUNTER_TTL_S = COUNTER_TTL_DAYS * HOURS_PER_DAY * SECONDS_PER_HOUR;
export const MAX_FIELD_CHARS = 256;

const EXTENSION_SCHEME = /^\s*(?:[a-z]+-)*extension:/i;
const WEB_PROTOCOL = /^https?:$/;
const DIRECTIVE_NAME = /^[a-z][a-z0-9-]{0,63}$/;
const SOURCE_KEYWORD = /^[a-z][a-z-]{0,31}$/;
const SCHEME_SEPARATOR_LENGTH = 1;

export type CspDisposition = 'enforce' | 'report' | typeof UNKNOWN;

export type CspKind = 'inline' | 'eval' | 'own-host' | 'third-party' | typeof UNKNOWN;

const KIND_OF_KEYWORD: ReadonlyMap<string, CspKind> = new Map([
  ['inline', 'inline'],
  ['eval', 'eval'],
  ['wasm-eval', 'eval'],
  ['self', 'own-host'],
]);

const COUNTED_DIRECTIVES: ReadonlySet<string> = new Set([
  'default-src',
  'script-src',
  'script-src-elem',
  'script-src-attr',
  'style-src',
  'style-src-elem',
  'style-src-attr',
  'img-src',
  'font-src',
  'connect-src',
  'frame-src',
  'worker-src',
  'manifest-src',
  'media-src',
  'object-src',
  'base-uri',
  'form-action',
  'frame-ancestors',
]);

function parseUrl(value: string | undefined): URL | null {
  try {
    return new URL(value ?? '');
  } catch {
    return null;
  }
}

export function isExtensionSource(value: string | undefined): boolean {
  return EXTENSION_SCHEME.test(value ?? '');
}

export function blockedHost(blocked: string | undefined): string {
  const url = parseUrl(blocked);
  if (url) {
    return (url.host || url.protocol.slice(0, -SCHEME_SEPARATOR_LENGTH)).slice(0, MAX_FIELD_CHARS);
  }
  return blocked !== undefined && SOURCE_KEYWORD.test(blocked) ? blocked : UNKNOWN;
}

export function documentPath(documentUri: string | undefined): string {
  const url = parseUrl(documentUri);
  return url && WEB_PROTOCOL.test(url.protocol)
    ? withoutSecrets(url.pathname).slice(0, MAX_FIELD_CHARS)
    : UNKNOWN;
}

export function cspDirective(value: string | undefined): string {
  return value !== undefined && DIRECTIVE_NAME.test(value) ? value : UNKNOWN;
}

export function cspDisposition(value: string | undefined): CspDisposition {
  return value === 'enforce' || value === 'report' ? value : UNKNOWN;
}

export function cspCounterDirective(value: string | undefined): string {
  return value !== undefined && COUNTED_DIRECTIVES.has(value) ? value : UNKNOWN;
}

export function cspKind(blocked: string | undefined, documentUri: string | undefined): CspKind {
  const keyword = KIND_OF_KEYWORD.get(blocked ?? '');
  if (keyword) return keyword;
  const host = parseUrl(blocked)?.host;
  const ownHost = parseUrl(documentUri)?.host;
  if (!host || !ownHost) return UNKNOWN;
  return host === ownHost ? 'own-host' : 'third-party';
}
