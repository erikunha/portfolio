'use client';

import {
  type KeyboardEvent,
  type RefObject,
  type UIEvent,
  useEffect,
  useId,
  useLayoutEffect,
  useMemo,
  useReducer,
  useRef,
  useState,
} from 'react';
import { flushSync } from 'react-dom';
import { IslandSlot } from '@/components/LazyIsland';
import { TerminalChromeBar } from '@/components/TerminalChromeBar';
import type { ShellStates } from '@/content/shell-states.schema';
import {
  fillShellState,
  ShellCommand,
  ShellLineKind,
  type ShellUi,
  shellStates,
} from '@/content/shell-ui';
import type { TerminalChrome } from '@/content/shell-ui.schema';
import type { SiteLocale } from '@/content/site-locale';
import { forgetInFlight } from '@/features/ask/ui/conversation.client';
import { SHELL_COMMAND_EVENT } from '@/lib/dom/events';
import { focusUnlessElsewhere } from '@/lib/dom/focus-unless-elsewhere';
import { hasModifier } from '@/lib/dom/has-modifier';
import { useAnnouncer } from '@/lib/hooks/use-announcer.client';
import { useBreakpoint } from '@/lib/hooks/use-breakpoint.client';
import { AnimatedPlaceholder, StaticPlaceholder } from './AnimatedPlaceholder.client';
import { revealShell, SHELL_LIVE_PROPS } from './reveal-shell';
import { ShellEmail } from './ShellEmail';
import { ShellLine, StopElapsed } from './ShellLines.client';
import { ShellToolbar } from './ShellToolbar.client';
import { loadShellAnswers } from './shell-answers.client';
import { historyStepFor, isCompositionEnter, parseShellInput, ShellInputKind } from './shell-input';
import { ShellKey } from './shell-keys';
import { TypedAnswerLine } from './TypedAnswerLine.client';
import { type Line, TranscriptAction, transcriptReducer } from './transcript';
import { useAskStream } from './useAskStream.client';
import { useCommandHistory } from './useCommandHistory.client';
import { usePrivacyCommands } from './usePrivacyCommands.client';

const COMMAND_FIELD = 'command';
const HELD_LINE = '[data-held]';
const SHELL_ROOT = '.interactive-shell';
const SUBPIXEL_PX = 1;
const ANNOUNCER_REGION_ATTRIBUTES = { 'aria-live': 'polite', 'aria-atomic': true } as const;

type Prompt = ReturnType<typeof usePrompt>;
type DraftLine<T extends Line = Line> = T extends unknown ? Omit<T, 'id'> : never;

type CommandActions = {
  print: (line: DraftLine, after?: number) => number;
  announce: (text: string) => void;
  follow: () => void;
  clear: () => void;
  runPrivacy: ReturnType<typeof usePrivacyCommands>;
  runLocal: (name: string, askedBy: number) => void;
};

function welcomeLines(ui: ShellUi, nextId: () => number): Line[] {
  return [{ id: nextId(), kind: ShellLineKind.Info, text: ui.welcome, welcome: true }];
}

function forgottenLines(ui: ShellUi, nextId: () => number, questions: number): Line[] {
  const count =
    questions === 1
      ? ui.conversationForgottenOne
      : fillShellState(ui.conversationForgottenMany, { count: String(questions) });
  return [
    { id: nextId(), kind: ShellLineKind.Output, text: ui.conversationForgotten },
    { id: nextId(), kind: ShellLineKind.Info, text: count },
  ];
}

function createLocalRunner(
  locale: SiteLocale,
  { ui, states }: { ui: ShellUi; states: ShellStates },
  { print, announce }: Pick<CommandActions, 'print' | 'announce'>,
  clears: RefObject<number>,
) {
  return (name: string, askedBy: number) => {
    const clearsWhenAsked = clears.current;
    const reply = (line: DraftLine, spoken: string) => {
      if (clears.current !== clearsWhenAsked) return;
      print(line, askedBy);
      announce(spoken);
    };
    const fail = () =>
      reply(
        { kind: ShellLineKind.Error, text: states.answersUnavailable },
        states.answersUnavailable,
      );
    loadShellAnswers(locale)
      .then((answers) => {
        const found = answers.find((entry) => entry.commands.includes(name));
        if (found) reply({ kind: found.kind, text: found.text }, ui.commandComplete);
        else fail();
      })
      .catch(fail);
  };
}

function usePrompt() {
  const [value, setValue] = useState('');
  const [focused, setFocused] = useState(false);
  const ref = useRef<HTMLInputElement>(null);
  const editedRef = useRef(false);
  const commands = useCommandHistory();

  useLayoutEffect(() => {
    const typed = ref.current?.value;
    if (typed) setValue(typed);
    if (document.activeElement === ref.current) setFocused(true);
  }, []);

  return {
    value,
    focused,
    setFocused,
    ref,
    commands,
    edit: (next: string) => {
      editedRef.current ||= next !== value;
      setValue(next);
    },
    restore: (command: string) => {
      if (!editedRef.current) setValue((current) => current || command);
    },
    focus: () =>
      focusUnlessElsewhere(ref.current, ref.current?.closest(SHELL_ROOT), { preventScroll: true }),
    reset: (sent: string) => {
      editedRef.current = false;
      setValue((current) => (current === sent ? '' : current));
    },
  };
}

function useFeed(history: Line[], typedFrom: number | null) {
  const ref = useRef<HTMLDivElement>(null);
  const followRef = useRef(true);
  const topRef = useRef(0);
  const revealedRef = useRef(history);

  const keepEndInView = () => {
    if (ref.current && followRef.current) {
      ref.current.scrollTop = ref.current.scrollHeight;
      topRef.current = ref.current.scrollTop;
    }
  };

  // biome-ignore lint/correctness/useExhaustiveDependencies: the effect reads only the stable feed ref, and a change in history or in the held lines is the signal to scroll it to the end
  useLayoutEffect(keepEndInView, [history, typedFrom]);

  useEffect(() => {
    if (revealedRef.current === history) return;
    revealedRef.current = history;
    revealShell(ref.current);
  }, [history]);

  return {
    ref,
    keepEndInView,
    follow: () => {
      followRef.current = true;
    },
    onScroll: (event: UIEvent<HTMLDivElement>) => {
      const feed = event.currentTarget;
      const gap = feed.scrollHeight - feed.scrollTop - feed.clientHeight;
      const moved = feed.scrollTop - topRef.current;
      topRef.current = feed.scrollTop;
      if (moved > 0) followRef.current ||= gap <= SUBPIXEL_PX;
      else if (moved < 0) followRef.current &&= gap < SUBPIXEL_PX;
    },
  };
}

function createCommandRunner(
  ui: ShellUi,
  prompt: Prompt,
  stream: ReturnType<typeof useAskStream>,
  actions: CommandActions,
) {
  const { announce, print } = actions;
  return (raw: string, fromField?: boolean) => {
    if (stream.isActive()) {
      announce(ui.busy);
      return;
    }
    const parsed = parseShellInput(raw);
    if (parsed.kind === ShellInputKind.Empty) return;
    stream.showWholeAnswer();
    const { command } = parsed;
    if (parsed.kind === ShellInputKind.Question && forgetInFlight()) {
      announce(ui.forgetting);
      return;
    }
    actions.follow();
    prompt.commands.record(command, !fromField);
    window.dispatchEvent(new CustomEvent(SHELL_COMMAND_EVENT));
    const askedBy = print({ kind: ShellLineKind.Prompt, text: `${ui.prompt} ${command}` });
    prompt.reset(raw);
    if (parsed.kind === ShellInputKind.Privacy) {
      void actions.runPrivacy(parsed.privacy);
      return;
    }
    if (parsed.kind === ShellInputKind.Question) {
      void stream.start(parsed.question, command);
      return;
    }
    if (parsed.kind === ShellInputKind.Clear) {
      actions.clear();
      announce(ui.cleared);
    } else actions.runLocal(parsed.name, askedBy);
    prompt.focus();
  };
}

function handlePromptKey(event: KeyboardEvent<HTMLInputElement>, prompt: Prompt) {
  const composing = event.nativeEvent.isComposing;
  if (isCompositionEnter(event.key, composing, event.keyCode)) {
    event.preventDefault();
    return;
  }
  const step = historyStepFor(event.key, { composing, modified: hasModifier(event) });
  if (step === null) return;
  event.preventDefault();
  prompt.edit(prompt.commands.recall(step, prompt.value));
}

function renderForm(
  ui: ShellUi,
  prompt: Prompt,
  run: (raw: string, fromField?: boolean) => void,
  { describedBy, busy, compact }: { describedBy: string; busy: boolean; compact: boolean },
) {
  return (
    <form
      className="shell-form"
      data-testid="shell-form"
      action={(data) => {
        const queued = data.get(COMMAND_FIELD);
        if (typeof queued === 'string') run(queued, true);
      }}
      onSubmit={(event) => {
        event.preventDefault();
        run(prompt.value, true);
      }}
    >
      <span className="shell-prompt">{ui.prompt}</span>
      <div className="shell-input-wrap">
        <input
          ref={prompt.ref}
          className="shell-input"
          name={COMMAND_FIELD}
          placeholder=" "
          enterKeyHint="send"
          value={prompt.value}
          onChange={(event) => {
            prompt.edit(event.target.value);
            prompt.commands.noteEdit();
          }}
          onFocus={() => prompt.setFocused(true)}
          onBlur={() => prompt.setFocused(false)}
          onKeyDown={(event) => handlePromptKey(event, prompt)}
          autoComplete="off"
          autoCapitalize="off"
          autoCorrect="off"
          spellCheck={false}
          aria-label={ui.inputLabel}
          aria-describedby={describedBy}
        />
        {!prompt.value &&
          (prompt.focused || busy ? (
            <StaticPlaceholder ui={ui} compact={compact} />
          ) : (
            <AnimatedPlaceholder ui={ui} compact={compact} />
          ))}
      </div>
    </form>
  );
}

function renderStopPill(ui: ShellUi, ref: RefObject<HTMLButtonElement | null>, onStop: () => void) {
  return (
    <button
      ref={ref}
      className="shell-stop-pill"
      type="button"
      aria-label={ui.stopLabel}
      onClick={onStop}
    >
      <span className="shell-stop-elapsed" aria-hidden="true">
        <StopElapsed template={ui.stopPill} />
      </span>
      <kbd className="shell-stop-key">{ui.escKey}</kbd>
    </button>
  );
}

function renderPrivacyNotice(ui: ShellUi) {
  return (
    <div className="shell-privacy-notice" data-testid="shell-privacy-notice">
      <p>
        {ui.privacy}{' '}
        <span className="shell-privacy-email">
          <ShellEmail ui={ui} />.
        </span>
      </p>
      <p>
        {ui.technicalPrivacy} <code>{ui.requestIdHeader}</code> {ui.technicalPrivacySuffix}{' '}
        <code>{ui.forgetEndpoint}</code>. {ui.technicalPrivacyScope}
      </p>
    </div>
  );
}

export function InteractiveShell({
  locale,
  ui,
  chrome,
}: {
  locale: SiteLocale;
  ui: ShellUi;
  chrome: TerminalChrome;
}) {
  const { isMobile } = useBreakpoint();
  const states = shellStates[locale];
  const accuracyId = useId();
  const lineId = useRef(0);
  const clearsRef = useRef(0);
  const nextId = () => ++lineId.current;
  const [history, dispatch] = useReducer(transcriptReducer, undefined, () =>
    welcomeLines(ui, nextId),
  );
  const { announce, region: announcerRegion } = useAnnouncer(ANNOUNCER_REGION_ATTRIBUTES);
  const stopRef = useRef<HTMLButtonElement>(null);
  const prompt = usePrompt();
  const stream = useAskStream({
    locale,
    ui,
    nextId,
    announce,
    dispatch,
    restoreInput: prompt.restore,
    onSettled: () => {
      if (stopRef.current === document.activeElement) prompt.focus();
    },
  });
  const onConversationForgotten = (questions: number) => {
    const lines = forgottenLines(ui, nextId, questions);
    stream.leaveConversation();
    dispatch({ type: TranscriptAction.ForgetConversation, lines });
    prompt.focus();
  };
  const runPrivacy = usePrivacyCommands({
    ui,
    states,
    nextId,
    dispatch,
    announce,
    focusInput: prompt.focus,
    onConversationForgotten,
  });
  const feed = useFeed(history, stream.typedFrom);
  const newestLimit = history.findLast((line) => line.kind === ShellLineKind.RateLimit);
  const print: CommandActions['print'] = (line, after) => {
    const id = nextId();
    dispatch({ type: TranscriptAction.Append, after, lines: [{ id, ...line }] });
    return id;
  };
  const runCommand = createCommandRunner(ui, prompt, stream, {
    announce,
    runPrivacy,
    print,
    runLocal: createLocalRunner(locale, { ui, states }, { print, announce }, clearsRef),
    follow: feed.follow,
    clear: () => {
      clearsRef.current += 1;
      stream.leaveConversation();
      dispatch({ type: TranscriptAction.Clear, lines: welcomeLines(ui, nextId) });
    },
  });

  function activateToolbarCommand(command: string) {
    const typed = prompt.value.trim();
    const holdsDraft = typed !== '' && !ui.commands.includes(typed);
    if (command === ShellCommand.Clear || stream.busy || holdsDraft) {
      runCommand(command);
      return;
    }
    prompt.edit(command);
    prompt.focus();
  }

  // biome-ignore lint/correctness/useExhaustiveDependencies: the callbacks reach state only through refs, setters and dispatch, so the ones of an earlier render act the same, and typing must not rebuild the lines
  const transcript = useMemo(
    () =>
      history.map((line) => (
        <ShellLine
          key={line.id}
          line={line}
          held={stream.typedFrom !== null && line.id >= stream.typedFrom}
          ui={ui}
          states={states}
          isMobile={isMobile}
          announce={announce}
          onReady={line === newestLimit ? announce : undefined}
          onRetry={runCommand}
          busy={stream.busy}
          onConversationForgotten={onConversationForgotten}
        />
      )),
    [history, stream.typedFrom, stream.busy, isMobile, ui],
  );

  return (
    // biome-ignore lint/a11y/noStaticElementInteractions: Escape bubbles from the focusable controls inside; the wrapper has no role, and scoping the stop key here keeps it out of a global keydown listener
    <div
      className="interactive-shell"
      onFocus={({ target }) => {
        if (!target.closest(HELD_LINE)) return;
        flushSync(stream.showWholeAnswer);
        target.scrollIntoView({ block: 'nearest' });
      }}
      onKeyDown={(event) => {
        const { key, nativeEvent } = event;
        if (key !== ShellKey.Escape || nativeEvent.isComposing) return;
        if (stream.isActive()) stream.stop();
        else if (stream.typedFrom === null) return;
        else stream.showWholeAnswer();
        event.preventDefault();
      }}
    >
      <TerminalChromeBar chrome={chrome} className="shell-chrome" tagClassName="shell-chrome-tag" />
      <div {...SHELL_LIVE_PROPS}>
        <div className="shell-feed-wrap">
          <div
            ref={feed.ref}
            onScroll={feed.onScroll}
            className="shell-feed"
            role="log"
            aria-label={ui.outputLabel}
            aria-live="polite"
            aria-busy={stream.busy}
            // biome-ignore lint/a11y/noNoninteractiveTabindex: the vertically scrollable log must be keyboard-focusable so arrow keys can scroll it (WCAG 2.1.1, axe scrollable-region-focusable)
            tabIndex={0}
          >
            {transcript}
            {stream.typedFrom === null ? null : (
              <TypedAnswerLine answer={stream.answer} ui={ui} onGrow={feed.keepEndInView} />
            )}
          </div>
          {stream.busy
            ? renderStopPill(ui, stopRef, () => {
                stream.stop();
                prompt.focus();
              })
            : null}
        </div>
        {renderForm(ui, prompt, runCommand, {
          describedBy: accuracyId,
          busy: stream.busy,
          compact: isMobile,
        })}
      </div>
      <IslandSlot />
      <p id={accuracyId} className="shell-ai-notice">
        {ui.accuracy}
      </p>
      {announcerRegion}
      {renderPrivacyNotice(ui)}
      <ShellToolbar ui={ui} busy={stream.busy} onActivate={activateToolbarCommand} />
    </div>
  );
}
