import { createMcpHandler } from 'mcp-handler';
import { askOnce } from '@/features/ask/server/ask-once';
import { registerAgentTools } from '@/lib/agent/mcp-tools';
import { HTTP_STATUS } from '@/lib/http/http-status';
import { getMcpLimit } from '@/lib/rate-limit/rate-limit';
import { withBodyLimit } from '@/lib/server/body-limit';
import { isForeignRequest } from '@/lib/server/fetch-metadata';
import { withRateLimit } from '@/lib/server/rate-limit-guard';
import { err } from '@/lib/server/route';

const MAX_MCP_BODY_BYTES = 4096;

export const maxDuration = 60;

const MCP_MAX_SUBSCRIPTIONS = 0;

const handler = createMcpHandler(
  (server) => {
    registerAgentTools(server, askOnce);
  },
  {
    maxSubscriptions: MCP_MAX_SUBSCRIPTIONS,
    serverInfo: {
      name: 'erikunha.dev',
      version: '1.0.0',
    },
  },
);

const MCP_RATE_LIMIT_MESSAGE = 'too many requests';

function isJsonArray(body: string): boolean {
  try {
    return Array.isArray(JSON.parse(body));
  } catch {
    return false;
  }
}

function singleOwnMessage(
  next: (req: Request) => Promise<Response>,
): (req: Request) => Promise<Response> {
  return async (req) => {
    if (isForeignRequest(req)) {
      return err({
        requestId: crypto.randomUUID(),
        status: HTTP_STATUS.forbidden,
        code: 'forbidden_origin',
        message: 'cross-site requests are not accepted',
      });
    }
    if (req.method === 'POST' && isJsonArray(await req.clone().text())) {
      return err({
        requestId: crypto.randomUUID(),
        status: HTTP_STATUS.badRequest,
        code: 'validation_failed',
        message: 'batch requests are not accepted',
      });
    }
    return next(req);
  };
}

const guarded = singleOwnMessage(handler);

export const POST = withRateLimit(
  withBodyLimit(guarded, MAX_MCP_BODY_BYTES),
  getMcpLimit,
  MCP_RATE_LIMIT_MESSAGE,
);
export const GET = withRateLimit(guarded, getMcpLimit, MCP_RATE_LIMIT_MESSAGE);
