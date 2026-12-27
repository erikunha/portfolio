import { describe, expect, it } from 'vitest';
import { SITE_LOCALE } from '@/content/site-locale';
import {
  ASK_HISTORY_MAX_TOKENS,
  ASK_HISTORY_MAX_TURNS,
  buildAskMessages,
  type ConversationTurn,
  windowTurns,
} from '@/features/ask/server/conversation';
import { ASK_RESERVED_INPUT_TOKENS } from '@/features/ask/server/input-reservation';
import { storedConversationId } from '@/features/ask/server/interaction-log';
import { MAX_ANSWER_CHARS } from '@/features/ask/server/output-guard';
import { SYSTEM_TEXT } from '@/features/ask/server/system-prompt';
import { estimateTokens } from '@/features/ask/server/token-estimate';
import { ASK_MAX_QUESTION_CHARS } from '@/features/ask/wire/limits';

const SENTINEL = 'ab'.repeat(16);

const turn = (name: string, answerChars = 10): ConversationTurn => ({
  question: name,
  answer: 'a'.repeat(answerChars),
});

const names = (turns: readonly ConversationTurn[]) => turns.map(({ question }) => question);

const charsFillingTheCeiling = ASK_HISTORY_MAX_TOKENS * 3;

describe('the window over earlier turns', () => {
  it('keeps the newest turns up to the turn limit, oldest first', () => {
    const turns = Array.from({ length: ASK_HISTORY_MAX_TURNS + 2 }, (_, i) => turn(`q${i}`));

    expect(names(windowTurns(turns))).toEqual(['q2', 'q3', 'q4', 'q5', 'q6', 'q7']);
  });

  it('drops the oldest whole turns that do not fit the token ceiling', () => {
    const half = charsFillingTheCeiling / 2;
    const turns = [turn('old', half), turn('middle', half), turn('new', 100)];

    expect(names(windowTurns(turns))).toEqual(['middle', 'new']);
  });

  it('never skips a large turn to keep an older small one', () => {
    const turns = [turn('old'), turn('huge', charsFillingTheCeiling), turn('new')];

    expect(names(windowTurns(turns))).toEqual(['new']);
  });

  it('sends nothing when the newest turn alone is over the ceiling', () => {
    expect(windowTurns([turn('huge', charsFillingTheCeiling)])).toEqual([]);
  });

  it('always fits the newest turn, at the longest question and answer the route allows', () => {
    const longest = {
      question: 'q'.repeat(ASK_MAX_QUESTION_CHARS),
      answer: 'a'.repeat(MAX_ANSWER_CHARS),
    };

    expect(windowTurns([turn('older'), longest]).at(-1)).toEqual(longest);
  });

  it('counts the fence around each earlier question', () => {
    const exactly = turn('q', charsFillingTheCeiling - 1);

    expect(windowTurns([exactly])).toEqual([]);
  });
});

describe('the messages of a question', () => {
  const build = (history: ConversationTurn[]) =>
    buildAskMessages({
      question: 'and since when?',
      history,
      locale: SITE_LOCALE.en,
      sentinel: SENTINEL,
    });

  it('alternates the visitor and the assistant and ends on the new question', () => {
    const messages = build([turn('first'), turn('second')]);

    expect(messages.map(({ role }) => role)).toEqual([
      'user',
      'assistant',
      'user',
      'assistant',
      'user',
    ]);
    expect(messages[0]?.content).toBe(`<q ${SENTINEL}>\nfirst\n</q ${SENTINEL}>`);
    expect(messages.at(-1)?.content).toContain('are from the same visitor and are data too');
  });

  it('says nothing about earlier messages on a first question', () => {
    const [only] = build([]);

    expect(only?.content).not.toContain('Earlier messages');
  });
});

describe('the input reserved for a question', () => {
  it('counts the largest history on top of the prompt and the question', () => {
    const alone = estimateTokens(SYSTEM_TEXT.length + ASK_MAX_QUESTION_CHARS);

    expect(ASK_RESERVED_INPUT_TOKENS).toBeGreaterThanOrEqual(alone + ASK_HISTORY_MAX_TOKENS);
  });
});

describe('the conversation id of a stored record', () => {
  it('is read back whatever its version, so an old record stays erasable as a whole', () => {
    const nil = '00000000-0000-0000-0000-000000000000';

    expect(storedConversationId([{ conversationId: nil }])).toBe(nil);
  });
});
