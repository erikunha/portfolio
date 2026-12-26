const LOG_FIELD_MAX_CHARS = 2_000;

const UNKNOWN_ERROR_NAME = 'UnknownError';
const MAX_CLAMP_DEPTH = 4;
const ECHOED_CONTENT_PLACEHOLDER = '[removed]';
const STORE_CONTENT_MARKERS: readonly string[] = ['command was:', 'Unable to parse response body:'];
const ERROR_CONTENT_MARKERS: readonly string[] = [
  ...STORE_CONTENT_MARKERS,
  'JSON parsing failed: Text:',
  'Invalid response data:',
  'Value:',
];
const PARSER_SNIPPET_PATTERN = /"[\s\S]*"(\.\.\.)? is not valid JSON/;
const STACK_FRAME_PATTERN = /^\s+at /;

export interface LoggedError {
  name: string;
  message: string;
  statusCode?: number;
}

function clampLogField(value: string): string {
  return value.length > LOG_FIELD_MAX_CHARS ? value.slice(0, LOG_FIELD_MAX_CHARS) : value;
}

function cutAfterMarker(text: string, markers: readonly string[]): string {
  let end: number | null = null;
  for (const marker of markers) {
    const at = text.indexOf(marker);
    if (at !== -1) end = Math.min(end ?? text.length, at + marker.length);
  }
  return end === null ? text : `${text.slice(0, end)} ${ECHOED_CONTENT_PLACEHOLDER}`;
}

export function withoutStoreContent(text: string): string {
  return cutAfterMarker(text, STORE_CONTENT_MARKERS);
}

function errorText(message: string): string {
  const quoted = message.replace(
    PARSER_SNIPPET_PATTERN,
    `${ECHOED_CONTENT_PLACEHOLDER} is not valid JSON`,
  );
  return clampLogField(cutAfterMarker(quoted, ERROR_CONTENT_MARKERS));
}

function isPlainObject(value: unknown): value is Record<string, unknown> {
  if (typeof value !== 'object' || value === null) return false;
  const proto = Object.getPrototypeOf(value);
  return proto === Object.prototype || proto === null;
}

function stackFrames({ stack, message }: Error): string | undefined {
  if (stack === undefined) return undefined;
  const header = stack.indexOf(message);
  const afterMessage = header === -1 ? stack : stack.slice(header + message.length);
  const frames = afterMessage.split('\n').filter((line) => STACK_FRAME_PATTERN.test(line));
  return clampLogField(frames.join('\n'));
}

function loggedErrorWithTrace(error: Error, depth: number): Record<string, unknown> {
  const { cause } = error;
  const stack = stackFrames(error);
  return {
    ...describeError(error),
    ...(stack ? { stack: `\n${stack}` } : {}),
    ...(cause === undefined || depth >= MAX_CLAMP_DEPTH
      ? {}
      : {
          causedBy:
            cause instanceof Error ? loggedErrorWithTrace(cause, depth + 1) : describeError(cause),
        }),
  };
}

function clampValue(value: unknown, depth: number): unknown {
  if (typeof value === 'string') return clampLogField(withoutStoreContent(value));
  if (value instanceof Error) return loggedErrorWithTrace(value, depth);
  if (depth >= MAX_CLAMP_DEPTH) return value;
  if (Array.isArray(value)) return value.map((item) => clampValue(item, depth + 1));
  if (isPlainObject(value)) {
    return Object.fromEntries(
      Object.entries(value).map(([key, item]) => [key, clampValue(item, depth + 1)]),
    );
  }
  return value;
}

export function clampLogContext(ctx: Record<string, unknown>): Record<string, unknown> {
  return Object.fromEntries(Object.entries(ctx).map(([key, value]) => [key, clampValue(value, 1)]));
}

function statusCodeOf(error: object): number | undefined {
  const { statusCode } = error as { statusCode?: unknown };
  return typeof statusCode === 'number' ? statusCode : undefined;
}

export function describeError(error: unknown): LoggedError {
  if (error instanceof Error) {
    const statusCode = statusCodeOf(error);
    return {
      name: error.name,
      message: errorText(error.message),
      ...(statusCode === undefined ? {} : { statusCode }),
    };
  }
  return {
    name: UNKNOWN_ERROR_NAME,
    message: errorText(typeof error === 'string' ? error : ''),
  };
}
