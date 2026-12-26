import { describe, expect, it } from 'vitest';
import { decideSettlement, type SettledUsage } from '@/features/ask/server/decide-settlement';
import { ASK_RESERVED_INPUT_TOKENS } from '@/features/ask/server/input-reservation';
import { ASK_MAX_OUTPUT_TOKENS } from '@/features/ask/wire/limits';

const RESOLVED: SettledUsage = {
  resolved: true,
  billedInputTokens: 120,
  outputTokens: 45,
  cacheReadTokens: 800,
  cacheWriteTokens: 30,
};

const UNRESOLVED: SettledUsage = {
  resolved: false,
  billedInputTokens: 0,
  outputTokens: 0,
  cacheReadTokens: 0,
  cacheWriteTokens: 0,
};

const CLEAN = {
  upstreamFailed: false,
  usageRejected: false,
  guardAborted: false,
  stoppedByServer: true,
  receivedChars: 29,
};

type Row = {
  name: string;
  usage: SettledUsage;
  run: Partial<typeof CLEAN>;
  expected: ReturnType<typeof decideSettlement>;
};

const known = (outputTokens: number) => ({
  billedInputTokens: ASK_RESERVED_INPUT_TOKENS,
  cacheReadTokens: 0,
  cacheWriteTokens: ASK_RESERVED_INPUT_TOKENS,
  outputTokens,
});

const ROWS: Row[] = [
  {
    name: 'resolved usage settles with every counted token, cache included',
    usage: RESOLVED,
    run: {},
    expected: {
      billedInputTokens: 120,
      outputTokens: 45,
      cacheReadTokens: 800,
      cacheWriteTokens: 30,
    },
  },
  {
    name: 'resolved usage settles even when the upstream reported an error',
    usage: RESOLVED,
    run: { upstreamFailed: true, usageRejected: true, receivedChars: 0 },
    expected: {
      billedInputTokens: 120,
      outputTokens: 45,
      cacheReadTokens: 800,
      cacheWriteTokens: 30,
    },
  },
  {
    name: 'upstream failed, usage rejected and no text from the model refunds everything',
    usage: UNRESOLVED,
    run: { upstreamFailed: true, usageRejected: true, receivedChars: 0 },
    expected: 'none',
  },
  {
    name: 'a provider failure after some text is not settled, because nothing here stopped the model',
    usage: UNRESOLVED,
    run: { upstreamFailed: true, usageRejected: true, stoppedByServer: false },
    expected: null,
  },
  {
    name: 'a provider failure before any text with usage still pending is not settled',
    usage: UNRESOLVED,
    run: { upstreamFailed: true, receivedChars: 0 },
    expected: null,
  },
  {
    name: 'an ending before the first text charges the reserved input only',
    usage: UNRESOLVED,
    run: { stoppedByServer: false, receivedChars: 0 },
    expected: known(0),
  },
  {
    name: 'a stop after some text charges the reserved input and that text',
    usage: UNRESOLVED,
    run: {},
    expected: known(10),
  },
  {
    name: 'a stop whose usage was rejected charges what is known',
    usage: UNRESOLVED,
    run: { usageRejected: true },
    expected: known(10),
  },
  {
    name: 'a finished answer whose usage only timed out is not settled',
    usage: UNRESOLVED,
    run: { stoppedByServer: false },
    expected: null,
  },
  {
    name: 'the estimate never exceeds the output limit of the request',
    usage: UNRESOLVED,
    run: { receivedChars: 100_000 },
    expected: known(ASK_MAX_OUTPUT_TOKENS),
  },
  {
    name: 'an answer the guard stopped is not settled, because the model is still writing',
    usage: UNRESOLVED,
    run: { guardAborted: true },
    expected: null,
  },
];

describe('decideSettlement', () => {
  it.each(ROWS)('$name', ({ usage, run, expected }) => {
    expect(decideSettlement({ ...CLEAN, ...run, usage })).toEqual(expected);
  });
});
