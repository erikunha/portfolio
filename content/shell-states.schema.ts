import { z } from 'zod';

const text = z.string().min(1);

export const ShellStatesSchema = z.object({
  thinkingElapsed: text,
  stderrCommand: text,
  timeoutName: text,
  timeoutBody: text,
  incomplete: text,
  retry: text,
  retryLabel: text,
  tryPrefix: text,
  tryCommand: text,
  trySuffix: text,
  slowDown: text,
  hoursUnit: text,
  minutesUnit: text,
  secondsUnit: text,
  localCommands: text,
  answersUnavailable: text,
  rateLimitReady: text,
});
export type ShellStates = z.infer<typeof ShellStatesSchema>;

export const OfflineNoticeSchema = z.object({
  badge: text,
  message: text,
});
export type OfflineNotice = z.infer<typeof OfflineNoticeSchema>;
