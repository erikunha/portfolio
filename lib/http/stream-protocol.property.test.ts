import { fc, test } from '@fast-check/vitest';
import { expect, it } from 'vitest';
import { encodeParsedFrame } from '@/features/ask/testing/golden-frames';
import { createStreamDecoder, type ParsedStreamChunk, parseStreamChunk } from './stream-protocol';

const MARKER = '\x00ERR:';
const PARTIAL_MARKERS = ['\x00ERR', '\x00ER', '\x00E', '\x00'];
const unicode = fc.string({ unit: 'binary', maxLength: 16 });
const wireText = fc
  .array(
    fc.oneof(
      unicode,
      fc.constantFrom(MARKER, ...PARTIAL_MARKERS, 'ERR:', ' ', '\n', '\ufeff', '🙂'),
      fc.integer({ min: 0xd800, max: 0xdfff }).map((unit) => String.fromCharCode(unit)),
    ),
    { maxLength: 6 },
  )
  .map((parts) => parts.join(''));

function expectedFrame(body: string): ParsedStreamChunk {
  const [answer = '', ...errors] = body.split(MARKER);
  if (errors.length > 0) {
    return {
      ok: false,
      displayText: answer.trim(),
      errorMessage: errors.join(MARKER).trim() || 'upstream error',
    };
  }
  const suffix = PARTIAL_MARKERS.find((marker) => answer.endsWith(marker));
  return { ok: true, displayText: answer.slice(0, answer.length - (suffix?.length ?? 0)).trim() };
}

const answerText = wireText.map((body) => body.trim()).filter((body) => !body.includes(MARKER));
const successfulText = answerText.filter(
  (text) => !PARTIAL_MARKERS.some((marker) => text.endsWith(marker)),
);
const errorText = wireText.map((body) => body.trim() || 'upstream error');
const representableFrame = fc.oneof(
  successfulText.map((displayText): ParsedStreamChunk => ({ ok: true, displayText })),
  fc.tuple(answerText, errorText).map(
    ([displayText, errorMessage]): ParsedStreamChunk => ({
      ok: false,
      displayText,
      errorMessage,
    }),
  ),
);

test.prop([wireText])('parses arbitrary Unicode according to the sentinel grammar', (body) => {
  expect(parseStreamChunk(body)).toEqual(expectedFrame(body));
});

test.prop([representableFrame])(
  'round trips representable frames through the golden encoder',
  (frame) => {
    expect(parseStreamChunk(encodeParsedFrame(frame))).toEqual(frame);
  },
);

function checkByteCuts(body: string) {
  const bytes = new TextEncoder().encode(body);
  const decoded = new TextDecoder().decode(bytes);
  const expected = expectedFrame(decoded);
  for (let cut = 0; cut <= bytes.length; cut += 1) {
    const decoder = createStreamDecoder();
    const prefix = decoder.decode(bytes.subarray(0, cut), { stream: true });
    expect(parseStreamChunk(prefix)).toEqual(expectedFrame(prefix));
    const accumulated =
      prefix + decoder.decode(bytes.subarray(cut), { stream: true }) + decoder.decode();
    expect(parseStreamChunk(accumulated), `byte cut ${cut}`).toEqual(expected);
  }
}

test.prop([wireText])(
  'preserves the decoded text and error at every UTF-8 byte cut',
  checkByteCuts,
);
test.each(['é\ufeffx', '\ud800\ufeff\ud800'])(
  'keeps embedded BOM across byte cuts in %j',
  checkByteCuts,
);

it.each(['\x00ER', '\x00ERR:'])('handles split marker %j', checkByteCuts);
it.each([{ ok: false as const, displayText: '', errorMessage: '\ud800' }])(
  'retains error frame %j',
  (frame) => {
    expect(parseStreamChunk(encodeParsedFrame(frame))).toEqual(frame);
  },
);
