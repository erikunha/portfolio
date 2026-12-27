import type { ConversationTurn } from '@/features/ask/server/conversation';
import { setTurnReader } from '@/features/ask/server/conversation-history';

const conversations = new Map<string, ConversationTurn[]>();

const readSeeded = async (conversationId: string): Promise<ConversationTurn[]> =>
  conversations.get(conversationId) ?? [];

export function seedEvalConversation(turns: readonly ConversationTurn[]): string {
  setTurnReader(readSeeded);
  const conversationId = crypto.randomUUID();
  conversations.set(conversationId, [...turns]);
  return conversationId;
}
