import 'server-only';
import { type ConversationTurn, windowTurns } from '@/features/ask/server/conversation';
import { DEADLINE_PASSED, withinMs } from '@/features/ask/server/deadline';
import { readStoredTurns } from '@/features/ask/server/interaction-log';
import { log } from '@/lib/log/log';
import { describeError } from '@/lib/log/log-error';
import { isRedisNotConfigured } from '@/lib/redis/redis';
import { noteRedisSkipped } from '@/lib/redis/redis-skip-notice';

const ASK_HISTORY_READ_DEADLINE_MS = 500;

export type TurnReader = (conversationId: string) => Promise<ConversationTurn[]>;

let turnReader: TurnReader = readStoredTurns;

export function setTurnReader(reader: TurnReader): void {
  turnReader = reader;
}

export async function readHistory(
  conversationId: string | null,
  requestId: string,
): Promise<ConversationTurn[]> {
  if (conversationId === null) return [];
  try {
    const turns = await withinMs(turnReader(conversationId), ASK_HISTORY_READ_DEADLINE_MS);
    if (turns !== DEADLINE_PASSED) return windowTurns(turns);
    log.warn('ask history read timed out, the question is answered alone', { requestId });
  } catch (err) {
    if (isRedisNotConfigured(err)) noteRedisSkipped();
    else {
      log.warn('ask history read failed, the question is answered alone', {
        requestId,
        error: describeError(err),
      });
    }
  }
  return [];
}
