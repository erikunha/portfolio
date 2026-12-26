import 'server-only';

import pino from 'pino';
import { clampLogContext, withoutStoreContent } from '@/lib/log/log-error';

// biome-ignore lint/style/noProcessEnv: the logger also runs on the edge runtime and must not import the validated env module, so it reads the runtime flags Next provides directly
const isEdge = process.env.NEXT_RUNTIME === 'edge';

const PRETTY_OUTPUT_ENV = 'development';

// biome-ignore lint/style/noProcessEnv: the logger also runs on the edge runtime and must not import the validated env module, so it reads the runtime flags Next provides directly
const nodeEnv = (): string | undefined => process.env.NODE_ENV;

type Ctx = Record<string, unknown>;

type Level = 'info' | 'warn' | 'error';

function edgeLog(level: Level, msg: string, ctx?: Ctx): void {
  console.log(
    JSON.stringify({
      level,
      msg,
      ts: new Date().toISOString(),
      env: nodeEnv(),
      ...(ctx && clampLogContext(ctx)),
    }),
  );
}

let pinoInstance: pino.Logger | null = null;

if (!isEdge) {
  const isDev = nodeEnv() !== 'production';
  const prettyOutput = nodeEnv() === PRETTY_OUTPUT_ENV;
  const baseOpts = {
    level: isDev ? 'debug' : 'info',
    base: { env: nodeEnv() ?? 'unknown' },
    serializers: { err: pino.stdSerializers.err },
  };
  pinoInstance = prettyOutput
    ? pino({
        ...baseOpts,
        transport: {
          target: 'pino-pretty',
          options: { colorize: true, translateTime: 'SYS:HH:MM:ss.l' },
        },
      })
    : pino(baseOpts);
}

function write(level: Level, message: string, ctx?: Ctx): void {
  const msg = withoutStoreContent(message);
  if (!pinoInstance) edgeLog(level, msg, ctx);
  else if (ctx) pinoInstance[level](clampLogContext(ctx), msg);
  else pinoInstance[level](msg);
}

export const log = {
  info: (msg: string, ctx?: Ctx) => write('info', msg, ctx),
  warn: (msg: string, ctx?: Ctx) => write('warn', msg, ctx),
  error: (msg: string, ctx?: Ctx) => write('error', msg, ctx),
};
