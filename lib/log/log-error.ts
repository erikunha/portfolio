import { withoutSecrets, withoutUrlQueries } from '@/lib/log/redact';

const LOG_FIELD_MAX_CHARS = 2_000;

const UNKNOWN_ERROR_NAME = 'UnknownError';
const MAX_CLAMP_DEPTH = 4;
const ECHOED_CONTENT_PLACEHOLDER = '[removed]';
const TOO_DEEP_PLACEHOLDER = '[too deep]';
const STORE_CONTENT_MARKERS: readonly string[] = ['command was:', 'Unable to parse response body:'];
const ERROR_CONTENT_MARKERS: readonly string[] = [
  ...STORE_CONTENT_MARKERS,
  'JSON parsing failed: Text:',
  'Invalid response data:',
  'Value:',
];
const PARSER_FAILURE = 'is not valid JSON';
const HEADER_VALUE_FAILURE = 'is an invalid header value';
const MAX_NESTED_ERRORS = 5;
const ERROR_CODE_PATTERN = /^[\w.-]{1,64}$/;
const STORE_ERROR_NAME = 'UpstashError';
const STORE_REPLY_CODE_PATTERN = /^[A-Z]{2,}\b/;
const STORE_COMMAND_PATTERN = /command was: \[+"([A-Za-z]+)"/;
const STACK_FRAME_PATTERN = /^\s+at /;

export interface LoggedError {
  name: string;
  message: string;
  code?: string | number;
  command?: string;
  statusCode?: number;
  stack?: string;
  causedBy?: LoggedError;
  errors?: LoggedError[];
}

function clampLogField(value: string): string {
  return value.length > LOG_FIELD_MAX_CHARS ? value.slice(0, LOG_FIELD_MAX_CHARS) : value;
}

function markerEnd(text: string, markers: readonly string[]): number | null {
  let end: number | null = null;
  for (const marker of markers) {
    const at = text.indexOf(marker);
    if (at !== -1) end = Math.min(end ?? text.length, at + marker.length);
  }
  return end;
}

function cutAfterMarker(text: string, markers: readonly string[]): string {
  const end = markerEnd(text, markers);
  return end === null ? text : `${text.slice(0, end)} ${ECHOED_CONTENT_PLACEHOLDER}`;
}

function cutContent(
  text: string,
  markers: readonly string[],
  quotingFailures: readonly string[],
): string {
  const failure = quotingFailures.find((phrase) => text.includes(phrase));
  const quote = failure === undefined ? -1 : text.indexOf('"');
  const end = markerEnd(text, markers);
  if (quote !== -1 && (end === null || quote < end)) {
    return `${text.slice(0, quote)}${ECHOED_CONTENT_PLACEHOLDER} ${failure}`;
  }
  return cutAfterMarker(text, markers);
}

function withoutStoreContent(text: string): string {
  return cutContent(text, STORE_CONTENT_MARKERS, [HEADER_VALUE_FAILURE]);
}

export function errorText(message: string): string {
  const cut = cutContent(message, ERROR_CONTENT_MARKERS, [PARSER_FAILURE, HEADER_VALUE_FAILURE]);
  return clampLogField(withoutSecrets(cut));
}

function writtenForm(value: unknown): unknown {
  if (typeof value !== 'object' || value === null) return value;
  const { toJSON } = value as { toJSON?: () => unknown };
  return typeof toJSON === 'function' ? toJSON.call(value) : value;
}

function stackFrames({ stack, message }: Error): string | undefined {
  if (stack === undefined) return undefined;
  const header = stack.indexOf(message);
  const afterMessage = header === -1 ? stack : stack.slice(header + message.length);
  const frames = afterMessage.split('\n').filter((line) => STACK_FRAME_PATTERN.test(line));
  return clampLogField(withoutUrlQueries(withoutSecrets(frames.join('\n'))));
}

function codeOf(error: Error): string | number | undefined {
  if (error.name === STORE_ERROR_NAME) return STORE_REPLY_CODE_PATTERN.exec(error.message)?.[0];
  const { code } = error as { code?: unknown };
  if (typeof code === 'number') return code;
  return typeof code === 'string' && ERROR_CODE_PATTERN.test(code) ? code : undefined;
}

function commandOf({ name, message }: Error): string | undefined {
  return name === STORE_ERROR_NAME ? STORE_COMMAND_PATTERN.exec(message)?.[1] : undefined;
}

function ownFields(error: Error): LoggedError {
  const code = codeOf(error);
  const command = commandOf(error);
  const { statusCode } = error as { statusCode?: unknown };
  return {
    name: error.name,
    message: errorText(error.message),
    ...(code === undefined ? {} : { code }),
    ...(command === undefined ? {} : { command }),
    ...(typeof statusCode === 'number' ? { statusCode } : {}),
  };
}

function nestedFields(error: Error, depth: number, traced: boolean): Partial<LoggedError> {
  if (depth >= MAX_CLAMP_DEPTH) return {};
  const follow = (nested: unknown): LoggedError => describeAt(nested, depth + 1, traced);
  return {
    ...(error.cause === undefined ? {} : { causedBy: follow(error.cause) }),
    ...(error instanceof AggregateError
      ? { errors: error.errors.slice(0, MAX_NESTED_ERRORS).map(follow) }
      : {}),
  };
}

function describeAt(error: unknown, depth: number, traced: boolean): LoggedError {
  if (!(error instanceof Error)) {
    return {
      name: UNKNOWN_ERROR_NAME,
      message: errorText(typeof error === 'string' ? error : ''),
    };
  }
  const stack = traced ? stackFrames(error) : undefined;
  return {
    ...ownFields(error),
    ...(stack ? { stack: `\n${stack}` } : {}),
    ...nestedFields(error, depth, traced),
  };
}

function clampValue(value: unknown, depth: number): unknown {
  if (value instanceof Error) return describeAt(value, depth, true);
  if (value instanceof Date) return value;
  const written = writtenForm(value);
  if (typeof written === 'string') {
    return clampLogField(withoutSecrets(withoutStoreContent(written)));
  }
  if (typeof written !== 'object' || written === null) return written;
  if (depth >= MAX_CLAMP_DEPTH) return TOO_DEEP_PLACEHOLDER;
  if (Array.isArray(written)) return written.map((item) => clampValue(item, depth + 1));
  return Object.fromEntries(
    Object.entries(written).map(([key, item]) => [key, clampValue(item, depth + 1)]),
  );
}

export function clampLogContext(ctx: Record<string, unknown>): Record<string, unknown> {
  return Object.fromEntries(Object.entries(ctx).map(([key, value]) => [key, clampValue(value, 1)]));
}

export function describeError(error: unknown): LoggedError {
  return describeAt(error, 1, false);
}
