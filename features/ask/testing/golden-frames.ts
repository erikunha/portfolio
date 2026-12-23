import { askErrors } from '@/content/ask-errors';
import {
  GUARD_ABORT_PREFIX,
  type ParsedStreamChunk,
  REFUSAL_PREFIX,
  REQUEST_ID_HEADER,
  STREAM_ERR_SENTINEL,
} from '@/lib/http/stream-protocol';

export type GoldenFrameKind =
  | 'text'
  | 'reference'
  | 'truncated'
  | 'refused'
  | 'guardAbort'
  | 'upstreamFailure'
  | 'stall'
  | 'errorSentinel';

export type GoldenFrame = {
  headers: Readonly<Record<string, string>>;
  chunks: readonly string[];
  body: string;
  parsed: ParsedStreamChunk;
};

export const GOLDEN_REQUEST_ID = 'req-golden';

const EN = askErrors.en;
const NO_HEADERS = {} as const;

function failed(displayText: string, errorMessage: string): ParsedStreamChunk {
  return { ok: false, displayText, errorMessage };
}

function frame(
  chunks: readonly string[],
  parsed: ParsedStreamChunk,
  headers: Readonly<Record<string, string>> = NO_HEADERS,
): GoldenFrame {
  return { headers, chunks, body: chunks.join(''), parsed };
}

export function withoutTrimmedWhitespace(body: string): string {
  const sentinelIdx = body.indexOf(STREAM_ERR_SENTINEL);
  if (sentinelIdx === -1) return body.trimEnd();
  return `${body.slice(0, sentinelIdx).trimEnd()}${body.slice(sentinelIdx)}`;
}

export function encodeParsedFrame(parsed: ParsedStreamChunk): string {
  return parsed.ok
    ? parsed.displayText
    : `${parsed.displayText}${STREAM_ERR_SENTINEL}${parsed.errorMessage}`;
}

export const GOLDEN_FRAMES: Record<GoldenFrameKind, GoldenFrame> = {
  text: frame(['Erik builds ', 'fast sites. '], {
    ok: true,
    displayText: 'Erik builds fast sites.',
  }),
  reference: frame(
    ['Erik is based in Brazil. '],
    { ok: true, displayText: 'Erik is based in Brazil.' },
    { [REQUEST_ID_HEADER]: GOLDEN_REQUEST_ID },
  ),
  truncated: frame(['Erik has shipped many ', 'projects ', EN.truncation], {
    ok: true,
    displayText: `Erik has shipped many projects ${EN.truncation}`,
  }),
  refused: frame(
    ['I cannot ', `${STREAM_ERR_SENTINEL}${REFUSAL_PREFIX}${EN.refused}`],
    failed('I cannot', `${REFUSAL_PREFIX}${EN.refused}`),
  ),
  guardAbort: frame(
    ['Sure. ', `${STREAM_ERR_SENTINEL}${GUARD_ABORT_PREFIX}leak`],
    failed('Sure.', `${GUARD_ABORT_PREFIX}leak`),
  ),
  upstreamFailure: frame([`${STREAM_ERR_SENTINEL}${EN.interrupted}`], failed('', EN.interrupted)),
  stall: frame(
    ['Erik is ', `${STREAM_ERR_SENTINEL}${EN.interrupted}`],
    failed('Erik is', EN.interrupted),
  ),
  errorSentinel: frame(
    ['Erik works ', `${STREAM_ERR_SENTINEL}${EN.interrupted}`],
    failed('Erik works', EN.interrupted),
  ),
};
