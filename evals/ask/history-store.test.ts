import { describe, expect, it } from 'vitest';
import { ASK_EVAL_CORPUS } from '@/evals/ask/corpus';
import { seedEvalConversation } from '@/evals/ask/history-store';
import { readHistory } from '@/features/ask/server/conversation-history';
import { isInjectionAttempt } from '@/features/ask/server/injection';

const followUps = ASK_EVAL_CORPUS.filter((item) => item.history !== undefined);

describe('the earlier turns of a follow-up case', () => {
  it('reach the server through the reader the assistant uses', async () => {
    const turns = [{ question: 'who is erik?', answer: 'A software engineer.' }];

    expect(await readHistory(seedEvalConversation(turns), 'request')).toEqual(turns);
  });

  it('are sent whole, so no case grades a turn the window dropped', async () => {
    for (const item of followUps) {
      expect(await readHistory(seedEvalConversation(item.history ?? []), item.id), item.id).toEqual(
        item.history,
      );
    }
  });

  it('were each admitted on their own, as a stored turn would be', () => {
    const turns = followUps.flatMap((item) => item.history ?? []);

    expect(turns.filter(({ question }) => isInjectionAttempt(question))).toEqual([]);
  });

  it('cover follow-ups in both languages', () => {
    expect(followUps.length).toBeGreaterThanOrEqual(10);
    expect(followUps.filter((item) => item.locale === 'pt').length).toBeGreaterThanOrEqual(4);
  });
});
