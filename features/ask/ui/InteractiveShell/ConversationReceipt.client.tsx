'use client';

import {
  type Dispatch,
  type KeyboardEvent,
  type MouseEvent,
  useEffect,
  useId,
  useLayoutEffect,
  useReducer,
  useRef,
} from 'react';
import { flushSync } from 'react-dom';
import type { ShellStates } from '@/content/shell-states.schema';
import { fillShellState, SHELL_LIMITS, type ShellUi } from '@/content/shell-ui';
import {
  forgetWithConversation,
  useConversationQuestions,
} from '@/features/ask/ui/conversation.client';
import { wasForgotten } from '@/features/ask/ui/forget-request.client';
import {
  COPY_STATUS,
  type CopyStatus,
  useCopyFeedback,
} from '@/lib/hooks/use-copy-feedback.client';
import { useCountdown } from '@/lib/hooks/use-countdown.client';
import { MS_PER_MINUTE } from '@/lib/time/time';
import {
  IDLE_VIEW,
  isErrorView,
  outcomeAction,
  RECEIPT_ACTION,
  RECEIPT_VIEW,
  type ReceiptAction,
  type ReceiptView,
  receiptViewReducer,
} from './receipt-view';
import { revealShell } from './reveal-shell';
import { ShellEmail } from './ShellEmail';
import { ShellKey } from './shell-keys';

const MESSAGE_TONE = { Danger: 'danger', Warning: 'warning' } as const;
const MESSAGE_ROLE = { Status: 'status', Alert: 'alert' } as const;
const MESSAGE_CLASS = { Message: 'shell-receipt-message', Body: 'shell-receipt-body' } as const;

function renderMessage({
  id,
  text,
  tone,
  role,
  className = MESSAGE_CLASS.Message,
}: {
  id: string;
  text: string;
  tone?: (typeof MESSAGE_TONE)[keyof typeof MESSAGE_TONE];
  role?: (typeof MESSAGE_ROLE)[keyof typeof MESSAGE_ROLE];
  className?: string;
}) {
  return (
    <span
      id={id}
      className={className}
      data-tone={tone}
      data-testid="shell-receipt-message"
      role={role}
    >
      {text}
    </span>
  );
}

function waitLabel(until: number, now: number, states: ShellStates): string {
  return `${Math.max(1, Math.ceil((until - now) / MS_PER_MINUTE))} ${states.minutesUnit}`;
}

function LabelStack({ labels, current }: { labels: readonly string[]; current: string }) {
  const all = labels.includes(current) ? labels : [...labels, current];
  return (
    <span className="shell-label-stack">
      {all.map((label) => (
        <span
          key={label}
          data-label=""
          data-current={label === current ? '' : undefined}
          aria-hidden={label === current ? undefined : true}
        >
          {label}
        </span>
      ))}
    </span>
  );
}

function errorCopy(kind: ReceiptView['kind'], ui: ShellUi): [string, string | undefined] {
  if (kind === RECEIPT_VIEW.Unavailable) return [ui.forgetUnavailable, undefined];
  if (kind === RECEIPT_VIEW.Offline) return [ui.forgetOffline, ui.forgetOfflineHint];
  if (kind === RECEIPT_VIEW.TimedOut) return [ui.forgetTimedOut, ui.forgetTimedOutHint];
  return [ui.forgetFailed, undefined];
}

type ReceiptProps = {
  ui: ShellUi;
  states: ShellStates;
  requestId: string;
  busy: boolean;
  announce: (text: string) => void;
  onForgotten: (questions: number) => void;
};

function useForget(props: ReceiptProps, questions: number, dispatch: Dispatch<ReceiptAction>) {
  const inFlight = useRef(false);
  const lifetime = useRef<AbortController | null>(null);

  useEffect(() => {
    const controller = new AbortController();
    lifetime.current = controller;
    return () => controller.abort();
  }, []);

  return async () => {
    if (inFlight.current) return;
    const { ui, states, requestId, announce, onForgotten } = props;
    inFlight.current = true;
    const controller = lifetime.current;
    dispatch({ type: RECEIPT_ACTION.Submit });
    announce(ui.forgetting);
    const { result } = await forgetWithConversation(requestId);
    inFlight.current = false;
    if (wasForgotten(result)) {
      onForgotten(questions);
      return;
    }
    if (controller?.signal.aborted) return;
    const settledAt = Date.now();
    const action = outcomeAction(result, settledAt);
    dispatch(action);
    if (action.type === RECEIPT_ACTION.Wait) {
      const left = waitLabel(action.until, settledAt, states);
      announce(fillShellState(ui.forgetWaitNotice, { left }));
    }
  };
}

function useCopyId({ ui, requestId, announce }: ReceiptProps) {
  const { status, copy } = useCopyFeedback({ resetMs: null });
  const idRef = useRef<HTMLElement>(null);

  function selectId() {
    const node = idRef.current;
    const selection = window.getSelection();
    if (!node || !selection) return;
    const range = document.createRange();
    range.selectNodeContents(node);
    selection.removeAllRanges();
    selection.addRange(range);
  }

  async function copyId() {
    const outcome = await copy(requestId);
    if (outcome === COPY_STATUS.Pending) return;
    if (outcome === COPY_STATUS.Copied) {
      announce(ui.copiedAnnouncement);
      return;
    }
    selectId();
    announce(ui.copyFailedAnnouncement);
  }

  return { status, idRef, copyId };
}

function useRevealedInFeed(viewKind: ReceiptView['kind'], copyStatus: CopyStatus) {
  const rootRef = useRef<HTMLSpanElement>(null);

  // biome-ignore lint/correctness/useExhaustiveDependencies: a new state or copy result can grow the receipt past the bottom of the scrolling log, so each change brings it back into view
  useLayoutEffect(() => {
    const root = rootRef.current;
    const feed = root?.closest<HTMLElement>('[role="log"]');
    if (!root || !feed) return;
    const overflow =
      root.getBoundingClientRect().bottom -
      (feed.getBoundingClientRect().bottom -
        Number.parseFloat(getComputedStyle(feed).paddingBottom));
    if (overflow > 0) feed.scrollTop += overflow;
    revealShell(root);
  }, [viewKind, copyStatus]);

  return rootRef;
}

function useReceiptControls(
  view: ReceiptView,
  dispatch: Dispatch<ReceiptAction>,
  {
    blocked,
    copyId,
    runForget,
  }: { blocked: boolean; copyId: () => Promise<void>; runForget: () => Promise<void> },
) {
  const primaryRef = useRef<HTMLButtonElement>(null);
  const secondaryRef = useRef<HTMLButtonElement>(null);
  const confirmShownAt = useRef(0);
  const confirming = view.kind === RECEIPT_VIEW.Confirm;

  function cancel() {
    flushSync(() => dispatch({ type: RECEIPT_ACTION.Cancel }));
    secondaryRef.current?.focus();
  }

  function onPrimary() {
    if (view.kind === RECEIPT_VIEW.Pending) return;
    if (confirming) {
      cancel();
      return;
    }
    void copyId();
  }

  function onSecondary(event: MouseEvent<HTMLButtonElement>) {
    if (blocked) return;
    if (view.kind === RECEIPT_VIEW.Idle) {
      confirmShownAt.current = Date.now();
      flushSync(() => dispatch({ type: RECEIPT_ACTION.Open }));
      primaryRef.current?.focus();
      return;
    }
    const tooSoon = Date.now() - confirmShownAt.current < SHELL_LIMITS.confirmArmMs;
    if (confirming && event.detail > 0 && tooSoon) return;
    void runForget();
  }

  function onKeyDown(event: KeyboardEvent<HTMLSpanElement>) {
    if (event.key !== ShellKey.Escape || !confirming) return;
    event.preventDefault();
    event.stopPropagation();
    cancel();
  }

  return { primaryRef, secondaryRef, onPrimary, onSecondary, onKeyDown };
}

function renderFeedback({
  view,
  ui,
  messageId,
  pendingText,
  waitLeft,
  copyStatus,
}: {
  view: ReceiptView;
  ui: ShellUi;
  messageId: string;
  pendingText: string;
  waitLeft: string;
  copyStatus: CopyStatus;
}) {
  if (view.kind === RECEIPT_VIEW.Pending) {
    return (
      <>
        {renderMessage({
          id: messageId,
          text: pendingText,
          tone: MESSAGE_TONE.Danger,
          role: MESSAGE_ROLE.Status,
        })}
        <span className="shell-receipt-progress" aria-hidden="true">
          <span />
        </span>
      </>
    );
  }
  if (isErrorView(view)) {
    const [text, hint] = errorCopy(view.kind, ui);
    return (
      <>
        {renderMessage({
          id: messageId,
          text,
          tone: MESSAGE_TONE.Danger,
          role: MESSAGE_ROLE.Alert,
        })}
        {hint === undefined ? (
          <span className="shell-receipt-hint">
            {ui.forgetEmailPrefix} <ShellEmail ui={ui} />
          </span>
        ) : (
          <span className="shell-receipt-hint">{hint}</span>
        )}
      </>
    );
  }
  if (view.kind === RECEIPT_VIEW.Waiting) {
    return (
      <>
        {renderMessage({
          id: messageId,
          text: fillShellState(ui.forgetWaitNotice, { left: waitLeft }),
          tone: MESSAGE_TONE.Warning,
        })}
        <span className="shell-receipt-hint">{ui.forgetWaitHint}</span>
      </>
    );
  }
  if (copyStatus === COPY_STATUS.Failed || copyStatus === COPY_STATUS.Unavailable) {
    return renderMessage({
      id: messageId,
      text: ui.copyFailedAnnouncement,
      tone: MESSAGE_TONE.Warning,
    });
  }
  return null;
}

function secondaryLabel(view: ReceiptView, ui: ShellUi, waitLeft: string): string {
  if (view.kind === RECEIPT_VIEW.Confirm) return ui.forgetConfirm;
  if (view.kind === RECEIPT_VIEW.Pending) return ui.forgetting;
  if (isErrorView(view)) return ui.forgetRetry;
  if (view.kind === RECEIPT_VIEW.Waiting) return fillShellState(ui.forgetWait, { left: waitLeft });
  return ui.forget;
}

function renderActions({
  view,
  ui,
  messageId,
  waitLeft,
  copyStatus,
  blocked,
  controls,
}: {
  view: ReceiptView;
  ui: ShellUi;
  messageId: string;
  waitLeft: string;
  copyStatus: CopyStatus;
  blocked: boolean;
  controls: ReturnType<typeof useReceiptControls>;
}) {
  const confirming = view.kind === RECEIPT_VIEW.Confirm;
  const pending = view.kind === RECEIPT_VIEW.Pending;
  const engaged = confirming || pending;
  const copied = copyStatus === COPY_STATUS.Copied;
  const copyText = copied ? ui.copied : ui.copy;
  return (
    <span className="shell-receipt-actions">
      <button
        ref={controls.primaryRef}
        type="button"
        className="btn shell-receipt-button"
        data-variant="secondary"
        data-testid="shell-receipt-primary"
        aria-disabled={pending}
        aria-describedby={engaged ? messageId : undefined}
        data-copied={copied && !engaged ? '' : undefined}
        onClick={controls.onPrimary}
      >
        <LabelStack
          labels={[ui.copy, ui.copied, ui.forgetCancel]}
          current={engaged ? ui.forgetCancel : copyText}
        />
      </button>
      <button
        ref={controls.secondaryRef}
        type="button"
        className="btn shell-receipt-button shell-receipt-forget"
        data-variant="secondary"
        data-testid="shell-receipt-secondary"
        aria-disabled={blocked}
        aria-busy={pending}
        aria-describedby={confirming || isErrorView(view) ? messageId : undefined}
        data-confirm={engaged ? '' : undefined}
        onClick={controls.onSecondary}
      >
        <LabelStack
          labels={[ui.forget, ui.forgetConfirm, ui.forgetting, ui.forgetRetry]}
          current={secondaryLabel(view, ui, waitLeft)}
        />
      </button>
    </span>
  );
}

export function ConversationReceipt(props: ReceiptProps) {
  const { ui, states, requestId, busy } = props;
  const questions = Math.max(1, useConversationQuestions());
  const [view, dispatch] = useReducer(receiptViewReducer, IDLE_VIEW);
  const now = useCountdown({
    until: view.kind === RECEIPT_VIEW.Waiting ? view.until : null,
    stepMs: MS_PER_MINUTE,
    onElapsed: () => dispatch({ type: RECEIPT_ACTION.Expire }),
  });
  const { status: copyStatus, idRef, copyId } = useCopyId(props);
  const runForget = useForget(props, questions, dispatch);
  const rootRef = useRevealedInFeed(view.kind, copyStatus);
  const messageId = useId();

  const counted = (one: string, many: string) =>
    questions === 1 ? one : fillShellState(many, { count: String(questions) });
  const waitLeft = view.kind === RECEIPT_VIEW.Waiting ? waitLabel(view.until, now, states) : '';
  const confirming = view.kind === RECEIPT_VIEW.Confirm;
  const pending = view.kind === RECEIPT_VIEW.Pending;
  const blocked = pending || view.kind === RECEIPT_VIEW.Waiting || busy;
  const controls = useReceiptControls(view, dispatch, { blocked, copyId, runForget });

  return (
    // biome-ignore lint/a11y/useSemanticElements: the receipt is phrasing content inside a log line, so it groups as a span (a fieldset needs form fields); Escape bubbles here from the confirm buttons so the shell's stop key never sees it
    <span
      ref={rootRef}
      className="shell-receipt"
      data-testid="shell-receipt"
      data-state={view.kind}
      role="group"
      aria-label={ui.receiptLabel}
      aria-live="off"
      aria-busy={pending}
      onKeyDown={controls.onKeyDown}
    >
      {confirming ? (
        <>
          <strong className="shell-receipt-title" data-tone="danger">
            {ui.forgetConfirmTitle}
          </strong>
          {renderMessage({
            id: messageId,
            text: counted(ui.forgetConfirmOne, ui.forgetConfirmMany),
            className: MESSAGE_CLASS.Body,
          })}
        </>
      ) : (
        <>
          <span className="shell-receipt-head">
            <span className="shell-receipt-title">{ui.receiptTitle}</span>
            <span className="shell-receipt-count">
              {counted(ui.receiptQuestionsOne, ui.receiptQuestionsMany)}
            </span>
            <span className="shell-receipt-retention">{ui.receiptRetention}</span>
          </span>
          <span className="shell-receipt-id">
            {ui.receiptIdLabel} <code ref={idRef}>{requestId}</code>
          </span>
          {renderFeedback({
            view,
            ui,
            messageId,
            pendingText: counted(ui.forgetPendingOne, ui.forgetPendingMany),
            waitLeft,
            copyStatus,
          })}
        </>
      )}
      {renderActions({ view, ui, messageId, waitLeft, copyStatus, blocked, controls })}
    </span>
  );
}
