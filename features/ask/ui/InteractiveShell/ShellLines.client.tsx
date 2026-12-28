'use client';

import { useEffect, useState } from 'react';
import type { ShellStates } from '@/content/shell-states.schema';
import { fillShellState, SHELL_STATE_TOKEN, ShellLineKind, type ShellUi } from '@/content/shell-ui';
import { asciiBar } from '@/lib/format/ascii-bar';
import { MS_PER_SECOND } from '@/lib/time/time';
import { ConversationReceipt } from './ConversationReceipt.client';
import { ShellEmail } from './ShellEmail';
import { formatRemaining, type Line, type LineKind } from './transcript';
import { useElapsedSeconds } from './useElapsed.client';

const KIND_CLASS: Record<LineKind, string> = {
  [ShellLineKind.Prompt]: 'shell-line-prompt',
  [ShellLineKind.Output]: 'shell-line-output',
  [ShellLineKind.Error]: 'shell-line-error',
  [ShellLineKind.Info]: 'shell-line-info',
  [ShellLineKind.Loading]: 'shell-line-loading',
  [ShellLineKind.Reference]: 'shell-line-reference',
  [ShellLineKind.Hint]: 'shell-line-hint',
  [ShellLineKind.RateLimit]: 'shell-line-ratelimit',
};
const COUNTDOWN_TICK_MS = MS_PER_SECOND;

const secondsUntil = (time: number, most: number) =>
  Math.max(0, Math.min(most, Math.ceil((time - Date.now()) / MS_PER_SECOND)));

export function ThinkingLine({ template }: { template: string }) {
  return fillShellState(template, { seconds: useElapsedSeconds() });
}

export function StopElapsed({ template }: { template: string }) {
  const seconds = useElapsedSeconds();
  const [before, after = ''] = template.split(SHELL_STATE_TOKEN.seconds);
  return (
    <>
      {before}
      <span className="shell-stop-time">{seconds}</span>
      {after}
    </>
  );
}

export function LineText({ text, ui }: { text: string; ui: ShellUi }) {
  const at = text.indexOf(ui.email);
  if (at < 0) return text;
  return (
    <>
      {text.slice(0, at)}
      <ShellEmail ui={ui} />
      {text.slice(at + ui.email.length)}
    </>
  );
}

export function RateLimitCountdown({
  seconds,
  retryAt,
  announcement,
  states,
  onReady,
}: {
  seconds: number;
  retryAt: number;
  announcement: string;
  states: ShellStates;
  onReady?: ((text: string) => void) | undefined;
}) {
  const [remaining, setRemaining] = useState(() => secondsUntil(retryAt, seconds));
  useEffect(() => {
    const tick = () => {
      const left = secondsUntil(retryAt, seconds);
      setRemaining(left);
      if (left === 0) clearInterval(id);
      return left;
    };
    const id = setInterval(() => {
      if (tick() === 0) onReady?.(states.rateLimitReady);
    }, COUNTDOWN_TICK_MS);
    tick();
    return () => clearInterval(id);
  }, [retryAt, seconds, onReady, states]);
  const headline =
    remaining === 0
      ? states.rateLimitReady
      : fillShellState(states.slowDown, { left: formatRemaining(remaining, states) });
  return (
    <>
      <span className="sr-only">{announcement}</span>
      <span aria-hidden="true">
        <strong className="shell-ratelimit-headline">{headline}</strong>
        <span className="shell-ratelimit-bar">[{asciiBar(1 - remaining / seconds)}]</span>
        <span>{states.localCommands}</span>
      </span>
    </>
  );
}

type ShellLineBodyProps = {
  line: Line;
  ui: ShellUi;
  states: ShellStates;
  isMobile: boolean;
  announce: (text: string) => void;
  onRetry: (command: string) => void;
  busy: boolean;
  onConversationForgotten: (questions: number) => void;
  onReady?: ((text: string) => void) | undefined;
};

type ShellLineProps = ShellLineBodyProps & { held?: boolean };

function ShellLineBody({
  line,
  ui,
  states,
  isMobile,
  announce,
  onRetry,
  busy,
  onConversationForgotten,
  onReady,
}: ShellLineBodyProps) {
  if (line.kind === ShellLineKind.Reference) {
    return (
      <ConversationReceipt
        ui={ui}
        states={states}
        requestId={line.text}
        busy={busy}
        announce={announce}
        onForgotten={onConversationForgotten}
      />
    );
  }
  if (line.kind === ShellLineKind.RateLimit && line.retryAfter && line.retryAt) {
    return (
      <RateLimitCountdown
        seconds={line.retryAfter}
        retryAt={line.retryAt}
        announcement={line.text}
        states={states}
        onReady={onReady}
      />
    );
  }
  if (line.kind === ShellLineKind.Hint) {
    return (
      <>
        {states.tryPrefix} <code>{states.tryCommand}</code> {states.trySuffix}{' '}
        <ShellEmail ui={ui} />
      </>
    );
  }
  const ai = line.kind === ShellLineKind.Output && line.ai;
  const notice =
    line.kind === ShellLineKind.Error || line.kind === ShellLineKind.Info ? line : undefined;
  const prefix = notice?.prefix;
  const retry = notice?.retry;
  const welcome = line.kind === ShellLineKind.Info && line.welcome;
  return (
    <>
      {ai ? <span className="shell-ai-label">{ui.aiLabel}: </span> : null}
      {prefix ? <strong className="shell-stderr-command">{prefix}</strong> : null}
      {prefix ? ' ' : null}
      <LineText text={welcome && isMobile ? ui.mobileWelcome : line.text} ui={ui} />
      {retry ? (
        <>
          {' '}
          <button
            type="button"
            className="shell-control"
            aria-label={states.retryLabel}
            onClick={() => onRetry(retry)}
          >
            {states.retry}
          </button>
        </>
      ) : null}
    </>
  );
}

export function ShellLine({ held = false, ...props }: ShellLineProps) {
  const { line, states } = props;
  if (line.kind === ShellLineKind.Loading) {
    return (
      <span
        className="shell-line shell-line-loading"
        aria-hidden="true"
        data-testid="shell-line-loading"
      >
        <span className="shell-stream-meta">
          <ThinkingLine template={states.thinkingElapsed} />
        </span>
      </span>
    );
  }
  const lang =
    line.kind === ShellLineKind.Output || line.kind === ShellLineKind.Error ? line.lang : undefined;
  return (
    <span
      className={`shell-line ${KIND_CLASS[line.kind]}`}
      data-kind={line.kind}
      data-held={held || undefined}
      lang={lang}
      translate={line.kind === ShellLineKind.Prompt ? 'no' : undefined}
    >
      <ShellLineBody {...props} />
    </span>
  );
}
