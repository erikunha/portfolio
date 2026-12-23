'use client';

import { type Dispatch, type RefObject, useRef } from 'react';
import type { ShellStates } from '@/content/shell-states.schema';
import { fillShellState, ShellLineKind, type ShellUi } from '@/content/shell-ui';
import {
  conversationQuestions,
  forgetWithConversation,
  holdForget,
  inConversation,
  latestConversationRequest,
} from '@/features/ask/ui/conversation.client';
import {
  type ForgetResult,
  forgetMany,
  wasForgotten,
} from '@/features/ask/ui/forget-request.client';
import { listRefs } from '@/lib/state/request-refs.client';
import { describeForget } from './forget-message';
import { PRIVACY_COMMAND_KIND, type PrivacyCommand } from './privacy-command';
import { TranscriptAction } from './transcript';

type Entry = {
  kind: typeof ShellLineKind.Output | typeof ShellLineKind.Error | typeof ShellLineKind.Info;
  text: string;
};

type PrivacyOptions = {
  ui: ShellUi;
  states: ShellStates;
  nextId: () => number;
  dispatch: Dispatch<TranscriptAction>;
  announce: (text: string) => void;
  focusInput: () => void;
  onConversationForgotten: (questions: number) => void;
};

type ForgetTargets = string | string[];

function listingReply(
  command: PrivacyCommand,
  refs: readonly string[],
  ui: ShellUi,
): Entry[] | undefined {
  if (command.kind === PRIVACY_COMMAND_KIND.Usage) {
    return [{ kind: ShellLineKind.Info, text: ui.privacyUsage }];
  }
  if (command.kind !== PRIVACY_COMMAND_KIND.List) return undefined;
  if (refs.length === 0) return [{ kind: ShellLineKind.Info, text: ui.privacyEmpty }];
  const header = fillShellState(ui.privacyHeader, { count: String(refs.length) });
  return [
    { kind: ShellLineKind.Info, text: header },
    ...refs.map(
      (id, index): Entry => ({ kind: ShellLineKind.Output, text: `${index + 1}. ${id}` }),
    ),
  ];
}

function forgetTargets(
  command: PrivacyCommand,
  refs: readonly string[],
): ForgetTargets | undefined {
  if (command.kind === PRIVACY_COMMAND_KIND.ForgetNumber) return refs[command.number - 1];
  if (command.kind === PRIVACY_COMMAND_KIND.ForgetId) return command.id;
  if (command.kind === PRIVACY_COMMAND_KIND.ForgetConversation) {
    return latestConversationRequest() ?? undefined;
  }
  if (command.kind !== PRIVACY_COMMAND_KIND.ForgetAll) return undefined;
  const latest = latestConversationRequest();
  const others = refs.filter((id) => !inConversation(id));
  const all = latest === null ? others : [latest, ...others];
  return all.length > 0 ? all : undefined;
}

function nothingToForget(command: PrivacyCommand, ui: ShellUi): Entry {
  if (command.kind === PRIVACY_COMMAND_KIND.ForgetAll) {
    return { kind: ShellLineKind.Info, text: ui.privacyEmpty };
  }
  if (command.kind === PRIVACY_COMMAND_KIND.ForgetConversation) {
    return { kind: ShellLineKind.Info, text: ui.privacyNoConversation };
  }
  const target = command.kind === PRIVACY_COMMAND_KIND.ForgetNumber ? String(command.number) : '';
  return { kind: ShellLineKind.Error, text: fillShellState(ui.privacyUnknown, { target }) };
}

async function forgetReport(
  targets: ForgetTargets,
  forget: (id: string) => Promise<ForgetResult>,
  ui: ShellUi,
  states: ShellStates,
): Promise<Entry[]> {
  const forgetLine = (id: string, result: ForgetResult): Entry => ({
    kind: wasForgotten(result) ? ShellLineKind.Output : ShellLineKind.Error,
    text: `${id} ${describeForget(result, ui, states)}`,
  });
  if (typeof targets === 'string') return [forgetLine(targets, await forget(targets))];
  const batch = await forgetMany(targets, forget);
  const lines = batch.results.map(({ id, result }) => forgetLine(id, result));
  if (batch.unattempted.length > 0) {
    const count = String(batch.unattempted.length);
    lines.push({
      kind: ShellLineKind.Info,
      text: fillShellState(ui.privacyNotAttempted, { count }),
    });
  }
  return lines;
}

async function runPrivacyCommand(
  options: PrivacyOptions,
  forgetBusy: RefObject<boolean>,
  command: PrivacyCommand,
) {
  const { ui, announce } = options;
  const push = (entries: Entry[]) =>
    options.dispatch({
      type: TranscriptAction.Append,
      lines: entries.map((entry) => ({ id: options.nextId(), ...entry })),
    });
  const finish = () => {
    announce(ui.commandComplete);
    options.focusInput();
  };
  const refs = listRefs();
  const listing = listingReply(command, refs, ui);
  if (listing) {
    push(listing);
    return finish();
  }
  if (forgetBusy.current) return announce(ui.forgetting);
  const targets = forgetTargets(command, refs);
  if (targets === undefined) {
    push([nothingToForget(command, ui)]);
    return finish();
  }
  forgetBusy.current = true;
  const releaseForget = holdForget();
  announce(ui.forgetting);
  const questions = conversationQuestions();
  let endedConversation = false;
  const forgetOne = async (id: string) => {
    const outcome = await forgetWithConversation(id);
    endedConversation ||= outcome.endedConversation;
    return outcome.result;
  };
  try {
    push(await forgetReport(targets, forgetOne, ui, options.states));
  } finally {
    forgetBusy.current = false;
    releaseForget();
  }
  if (endedConversation) return options.onConversationForgotten(questions);
  finish();
}

export function usePrivacyCommands(options: PrivacyOptions) {
  const forgetBusyRef = useRef(false);
  return (command: PrivacyCommand) => runPrivacyCommand(options, forgetBusyRef, command);
}
