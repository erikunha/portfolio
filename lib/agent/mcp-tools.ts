import type { McpServer } from '@modelcontextprotocol/server';
import { z } from 'zod';
import { HIRING_PROFILE, HiringProfileSchema } from '@/lib/hiring-profile';
import {
  ASK_DAILY_REQUESTS,
  ASK_HOURLY_REQUESTS,
  ASK_MAX_QUESTION_CHARS,
  ASK_REPEAT_WINDOW_S,
} from '@/lib/rate-limit/ask-limits';

type AskAnswer = { ok: boolean; text: string; requestId: string | null };
export type AskQuestion = (question: string, visitor: Request | undefined) => Promise<AskAnswer>;

const MIN_QUESTION_LENGTH = 1;

const FORGET_ENDPOINT_PATH = '/api/log/forget';

function forgetNote(requestId: string): string {
  return `request id ${requestId}: if the ask log stored this exchange, POST {"requestId":"${requestId}"} to ${FORGET_ENDPOINT_PATH} with Content-Type: application/json to delete it. A question the site turns away is not stored.`;
}

function toolResult({ ok, text, requestId }: AskAnswer) {
  return {
    content: [
      { type: 'text' as const, text },
      ...(requestId ? [{ type: 'text' as const, text: forgetNote(requestId) }] : []),
    ],
    ...(ok ? {} : { isError: true as const }),
    ...(requestId ? { _meta: { requestId } } : {}),
  };
}

function profileResult() {
  return {
    content: [{ type: 'text' as const, text: JSON.stringify(HIRING_PROFILE) }],
    structuredContent: HIRING_PROFILE,
  };
}

export function registerAgentTools(server: McpServer, askOnce: AskQuestion): void {
  server.registerTool(
    'get_profile',
    {
      title: 'Get hiring profile',
      description:
        "Return Erik Cunha's structured HiringProfile: employers, primary/secondary stack, quantified receipts, education, and availability. Read-only; same data as /api/erik.json.",
      inputSchema: z.object({}),
      outputSchema: HiringProfileSchema,
      annotations: { readOnlyHint: true, idempotentHint: true, openWorldHint: false },
    },
    async () => profileResult(),
  );

  server.registerTool(
    'ask_erik',
    {
      title: 'Ask Erik',
      description: `Ask a natural-language question about Erik Cunha's experience, stack, projects, or availability. Answered by Claude Haiku 5.5 grounded only in the site's CV context. Limits: the caller's address is forwarded, so each address gets ${ASK_HOURLY_REQUESTS} questions per rolling hour and ${ASK_DAILY_REQUESTS} per UTC day, which starts at 00:00 UTC. The same question from that address is refused for ${ASK_REPEAT_WINDOW_S} seconds. Daily and monthly dollar budgets, shared by all callers, cap the cost. Failures set isError. The result carries the request id; POST it to ${FORGET_ENDPOINT_PATH} to delete the exchange if it was stored.`,
      inputSchema: z.object({
        question: z
          .string()
          .min(MIN_QUESTION_LENGTH)
          .max(ASK_MAX_QUESTION_CHARS)
          .describe('A natural-language question about Erik.'),
      }),
      annotations: { readOnlyHint: false, idempotentHint: false, openWorldHint: true },
    },
    async ({ question }, ctx) => toolResult(await askOnce(question, ctx.http?.req)),
  );
}
