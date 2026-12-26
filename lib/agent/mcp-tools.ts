import type { McpServer } from '@modelcontextprotocol/server';
import { z } from 'zod';
import { HIRING_PROFILE, HiringProfileSchema } from '@/lib/hiring-profile';

type AskAnswer = { ok: boolean; text: string; requestId: string | null };
export type AskQuestion = (
  question: string,
  clientHeaders: Headers | undefined,
  signal: AbortSignal | undefined,
) => Promise<AskAnswer>;

const MIN_QUESTION_LENGTH = 1;
const MAX_QUESTION_LENGTH = 500;

const FORGET_ENDPOINT_PATH = '/api/log/forget';

function forgetNote(requestId: string): string {
  return `request id ${requestId}: POST {"requestId":"${requestId}"} to ${FORGET_ENDPOINT_PATH} with Content-Type: application/json to delete this exchange from the ask log.`;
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
      description:
        "Ask a natural-language question about Erik Cunha's experience, stack, projects, or availability. Answered by Claude Haiku 5.5 grounded only in the site's CV context. Rate limit: the caller's address is forwarded, so each caller gets 8 questions per rolling hour and 20 per UTC day, which starts at 00:00 UTC, and the 60-second duplicate-question check; a shared monthly dollar budget is the hard cost cap. Failures set isError. The result carries the request id; POST it to /api/log/forget to delete the stored exchange.",
      inputSchema: z.object({
        question: z
          .string()
          .min(MIN_QUESTION_LENGTH)
          .max(MAX_QUESTION_LENGTH)
          .describe('A natural-language question about Erik.'),
      }),
      annotations: { readOnlyHint: false, idempotentHint: false, openWorldHint: true },
    },
    async ({ question }, ctx) =>
      toolResult(await askOnce(question, ctx.http?.req?.headers, ctx.http?.req?.signal)),
  );
}
