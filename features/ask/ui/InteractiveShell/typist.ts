const LETTER_MS = 16;
const RHYTHM_FLOOR = 0.45;
const RHYTHM_RANGE = 0.8;
const WORD_GAP_MS = 27;
const SENTENCE_PAUSE_MS = 420;
const CLAUSE_PAUSE_MS = 200;
const COMFORTABLE_BACKLOG = 120;
const DECODE_FLOOR_MS = 90;
const DECODE_RANGE_MS = 170;
const MAX_DECODING = 12;
const GLYPH_MS = 55;
const FIRST_KATAKANA = 0xff71;
const KATAKANA_COUNT = 44;
const NOISE_STEP = 127.1;
const NOISE_SEED_STEP = 311.7;
const NOISE_SPREAD = 43_758.5453;
const LAST_BASIC_CODE_POINT = 0xffff;
const WHITESPACE = /\s/;
const SENTENCE_END = /[.!?]/;
const CLAUSE_END = /[,;:]/;

const Noise = { rhythm: 1, decode: 2, glyph: 3 } as const;

export type TypedLetter = { at: number; letter: string; glyph: string | null };
export type TypedFrame = { text: string; decoding: readonly TypedLetter[] };

function noise(at: number, seed: number): number {
  const wave = Math.sin(at * NOISE_STEP + seed * NOISE_SEED_STEP) * NOISE_SPREAD;
  return wave - Math.floor(wave);
}

function letterAt(text: string, at: number): string {
  const wide = (text.codePointAt(at) ?? 0) > LAST_BASIC_CODE_POINT;
  return text.slice(at, at + (wide ? 2 : 1));
}

function pauseAfter(text: string, at: number, letter: string): number {
  if (!WHITESPACE.test(letter)) return 0;
  const previous = text.charAt(at - 1);
  if (SENTENCE_END.test(previous)) return SENTENCE_PAUSE_MS;
  return CLAUSE_END.test(previous) ? CLAUSE_PAUSE_MS : WORD_GAP_MS;
}

export function createTypist() {
  let answer = '';
  let shown = 0;
  let dueAt = 0;
  let recent: { at: number; letter: string; clearAt: number }[] = [];

  function type() {
    const letter = letterAt(answer, shown);
    const pace = Math.min(1, COMFORTABLE_BACKLOG / (answer.length - shown));
    const rhythm = RHYTHM_FLOOR + RHYTHM_RANGE * noise(shown, Noise.rhythm);
    const decodeMs = WHITESPACE.test(letter)
      ? 0
      : DECODE_FLOOR_MS + DECODE_RANGE_MS * noise(shown, Noise.decode);
    recent = [...recent.slice(1 - MAX_DECODING), { at: shown, letter, clearAt: dueAt + decodeMs }];
    dueAt += (LETTER_MS * rhythm + pauseAfter(answer, shown, letter)) * pace;
    shown += letter.length;
  }

  return {
    receive: (text: string, now: number) => {
      if (shown >= answer.length) dueAt = Math.max(dueAt, now);
      answer = text;
      shown = Math.min(shown, text.length);
    },
    skip: () => {
      shown = answer.length;
      recent = [];
    },
    advance: (now: number): TypedFrame => {
      while (shown < answer.length && dueAt <= now) type();
      const from = recent.findIndex(({ clearAt }) => clearAt > now);
      recent = from < 0 ? [] : recent.slice(from);
      const [first] = recent;
      if (!first) return { text: answer.slice(0, shown), decoding: [] };
      const tick = Math.floor(now / GLYPH_MS);
      return {
        text: answer.slice(0, first.at),
        decoding: recent.map(({ at, letter, clearAt }) => ({
          at,
          letter,
          glyph:
            clearAt > now
              ? String.fromCharCode(
                  FIRST_KATAKANA + Math.floor(noise(at + tick, Noise.glyph) * KATAKANA_COUNT),
                )
              : null,
        })),
      };
    },
    isResting: () => shown >= answer.length && recent.length === 0,
  };
}
