import { SHELL_PROMPT } from './brand';
import { SHELL_LIMITS } from './shell-limits';
import type { ShellUi } from './shell-ui.schema';

export type { ShellUi };

import type { ShellStates } from './shell-states.schema';
import { SITE_LOCALE, type SiteLocale } from './site-locale';
import { EMAIL_ADDRESS } from './social-urls';

export const ShellCommand = {
  Help: 'help',
  WhoIs: 'whois',
  WhoAmI: 'whoami',
  WhoIsRecursive: 'whois --recursive',
  WhoAmIRecursive: 'whoami --recursive',
  Stack: 'cat stack.md',
  Now: 'cat ~/.now',
  Contact: 'contact',
  Clear: 'clear',
  Privacy: 'privacy',
  AskPrefix: 'ask ',
} as const;

export const ShellLineKind = {
  Prompt: 'prompt',
  Output: 'output',
  Error: 'error',
  Info: 'info',
  Loading: 'loading',
  Reference: 'reference',
  Hint: 'hint',
  RateLimit: 'ratelimit',
} as const;

export { SHELL_LIMITS };

const ROUTED_ELSEWHERE: readonly string[] = [
  ShellCommand.Clear,
  ShellCommand.Privacy,
  ShellCommand.AskPrefix,
];

export const LOCAL_SHELL_COMMANDS: ReadonlySet<string> = new Set(
  Object.values(ShellCommand).filter((command) => !ROUTED_ELSEWHERE.includes(command)),
);

export const shellAnswersPath = (locale: SiteLocale): string => `/shell-answers/${locale}`;

export const SHELL_STATE_TOKEN = {
  seconds: '{seconds}',
  left: '{left}',
  count: '{count}',
  target: '{target}',
} as const;

export function fillShellState(
  template: string,
  values: Partial<Record<keyof typeof SHELL_STATE_TOKEN, string>>,
): string {
  let filled = template;
  for (const key of Object.keys(values) as (keyof typeof SHELL_STATE_TOKEN)[]) {
    filled = filled.replace(SHELL_STATE_TOKEN[key], values[key] ?? '');
  }
  return filled;
}

export const shellStates: Record<SiteLocale, ShellStates> = {
  [SITE_LOCALE.en]: {
    thinkingElapsed: '[ thinking {seconds}s ]',
    stderrCommand: 'ask:',
    timeoutName: 'timeout',
    timeoutBody: 'the model went quiet for {seconds}s.',
    incomplete: 'The answer is incomplete.',
    retry: '[ RETRY ]',
    retryLabel: 'Retry the last question',
    tryPrefix: 'try:',
    tryCommand: ShellCommand.Stack,
    trySuffix: '(works offline) or write to',
    slowDown: '! question limit reached: wait {left}',
    hoursUnit: 'h',
    minutesUnit: 'min',
    secondsUnit: 's',
    localCommands: 'help, contact and whoami still work.',
    answersUnavailable: 'the answer did not load: run the command again',
    rateLimitReady: '> ready: you can ask again',
  },
  [SITE_LOCALE.pt]: {
    thinkingElapsed: '[ pensando {seconds}s ]',
    stderrCommand: 'ask:',
    timeoutName: 'tempo esgotado',
    timeoutBody: 'o modelo ficou em silêncio por {seconds}s.',
    incomplete: 'A resposta está incompleta.',
    retry: '[ TENTAR DE NOVO ]',
    retryLabel: 'Tentar de novo a última pergunta',
    tryPrefix: 'tente:',
    tryCommand: ShellCommand.Stack,
    trySuffix: '(funciona offline) ou escreva para',
    slowDown: '! limite de perguntas atingido: espere {left}',
    hoursUnit: 'h',
    minutesUnit: 'min',
    secondsUnit: 's',
    localCommands: 'help, contact e whoami continuam funcionando.',
    answersUnavailable: 'a resposta não carregou: rode o comando de novo',
    rateLimitReady: '> pronto: você já pode perguntar de novo',
  },
};

export const shellLoadingLabel: Record<SiteLocale, string> = {
  [SITE_LOCALE.en]: 'Loading interactive shell',
  [SITE_LOCALE.pt]: 'Carregando shell interativo',
};

export const shellUi: Record<SiteLocale, ShellUi> = {
  [SITE_LOCALE.en]: {
    welcome: 'Type help, or ask anything about Erik.',
    mobileWelcome: 'welcome. type help, or fill the prompt from a chip.',
    inputLabel: 'shell command',
    outputLabel: 'shell output',
    toolbarLabel: 'Shell shortcuts',
    prompt: SHELL_PROMPT,
    placeholder: 'type a command or ask about Erik…',
    mobilePlaceholder: 'ask about Erik…',
    suggestions: [
      ShellCommand.Help,
      ShellCommand.WhoIs,
      ShellCommand.Stack,
      ShellCommand.Now,
      'what are your strongest projects?',
      'what do you build with agents and LLMs?',
    ],
    mobileSuggestions: [
      ShellCommand.Help,
      ShellCommand.WhoIs,
      ShellCommand.Stack,
      ShellCommand.Now,
      'strongest projects?',
      'what do you build?',
    ],
    commands: [
      ShellCommand.Help,
      ShellCommand.WhoIs,
      ShellCommand.Stack,
      ShellCommand.Now,
      ShellCommand.Contact,
      ShellCommand.Privacy,
      ShellCommand.Clear,
    ],
    commandHint: 'anything else → Claude',
    aiLabel: '[AI] Claude',
    thinking: 'thinking...',
    stopPill: '■ stop · {seconds}s',
    escKey: 'esc',
    stopLabel: 'Stop answer',
    stoppedBefore: 'stopped before an answer. No answer was received.',
    stoppedPartial: 'stopped. The answer above is incomplete.',
    started: 'answer started',
    complete: 'answer complete',
    commandComplete: 'Command complete',
    cleared: 'log cleared',
    busy: 'Answer in progress. Stop it to send another. Your draft is kept.',
    empty: '(empty response. Try again.)',
    errorPrefix: 'error:',
    serverError: 'The server could not answer. Try again in a minute.',
    requestTooLarge: 'That question is too long. Shorten it and try again.',
    answerWithheld: 'The answer was stopped by a safety check. Try rephrasing the question.',
    bodyUnavailable: 'no answer came back. Try again.',
    offline: 'offline: reconnect to ask Claude. Built-in commands still work.',
    networkError: 'Connection failed. Reconnect and retry. Built-in commands still work.',
    localAvailable: 'Built-in commands still work.',
    receiptTitle: 'RECEIPT',
    receiptQuestionsOne: 'this conversation · 1 question',
    receiptQuestionsMany: 'this conversation · {count} questions',
    receiptRetention: 'kept 90 days',
    receiptIdLabel: 'id',
    receiptLabel: 'Privacy receipt for this conversation',
    conversationForgotten: '✓ conversation forgotten. Nothing is kept.',
    conversationForgottenOne:
      '1 question removed from the log · a new conversation starts with your next question',
    conversationForgottenMany:
      '{count} questions removed from the log · a new conversation starts with your next question',
    forgetConfirmTitle: 'FORGET THIS CONVERSATION?',
    forgetConfirmOne: '1 question and its answer leave the 90-day log. This cannot be undone.',
    forgetConfirmMany:
      '{count} questions and their answers leave the 90-day log. This cannot be undone.',
    forgetCancel: 'cancel',
    forgetConfirm: 'forget',
    forgetPendingOne: 'deleting 1 question from the log…',
    forgetPendingMany: 'deleting {count} questions from the log…',
    forgetUnavailable: '✕ could not forget: storage unavailable. Nothing was deleted.',
    forgetEmailPrefix: 'or email this id to',
    forgetOffline: '✕ no connection. Nothing was deleted.',
    forgetOfflineHint: 'check your network and try again',
    forgetTimedOut: '✕ no answer in time. The conversation may already be deleted.',
    forgetTimedOutHint: 'retry to be sure it is gone',
    forgetRetry: 'retry forget',
    forgetWaitNotice: '◔ too many forget requests. Try again in {left}.',
    forgetWaitHint: 'nothing was deleted yet · copy the id to forget it later',
    forgetWait: 'forget · {left}',
    forgetting: 'forgetting',
    forgetDeleted: '✓ done, no record kept under this id or its conversation',
    forgetFailed: '! could not delete, try again',
    forgetRateLimited: 'too many forget requests, try again in {left}',
    privacyEmpty: 'this session has not logged any request.',
    privacyHeader: 'requests logged this session: {count}',
    privacyUsage:
      'usage: privacy | privacy forget (this conversation) | privacy forget <number|id> | privacy forget --all',
    privacyUnknown: '! no request {target} in this session.',
    privacyNotAttempted: '{count} not attempted, run it again after the wait.',
    privacyNoConversation: 'this conversation has no logged question yet.',
    copy: 'copy id',
    forget: 'forget conversation',
    copied: '✓ copied',
    copiedAnnouncement: 'Request id copied',
    copyFailedAnnouncement: 'copy failed. The id is selected: copy it by hand.',
    accuracy:
      "AI answers are generated by Claude from Erik's public content and can be wrong. Check anything that matters.",
    privacy:
      "Question and answer are stored for 90 days. The question, with the earlier ones of this conversation, goes to Anthropic's model. Forget conversation on the receipt under the latest answer deletes the whole conversation, or email",
    email: EMAIL_ADDRESS,
    emailHref: `mailto:${EMAIL_ADDRESS}`,
    technicalPrivacy: 'If you are technical, you can also POST your request ID (in the',
    requestIdHeader: 'X-Request-Id',
    technicalPrivacySuffix: 'response header) directly to',
    forgetEndpoint: '/api/log/forget',
    technicalPrivacyScope: 'Any one request id of a conversation deletes the whole conversation.',
    noscript: 'The interactive shell needs JavaScript. Email me at',
  },
  [SITE_LOCALE.pt]: {
    welcome: 'Digite help ou pergunte qualquer coisa sobre o Erik.',
    mobileWelcome: 'bem-vindo. digite help ou preencha o prompt a partir de um chip.',
    inputLabel: 'comando do shell',
    outputLabel: 'saída do shell',
    toolbarLabel: 'Atalhos do shell',
    prompt: SHELL_PROMPT,
    placeholder: 'digite um comando ou pergunte sobre o Erik…',
    mobilePlaceholder: 'pergunte sobre o Erik…',
    suggestions: [
      ShellCommand.Help,
      ShellCommand.WhoIs,
      ShellCommand.Stack,
      ShellCommand.Now,
      'quais são seus projetos mais fortes?',
      'o que você constrói com agentes e LLMs?',
    ],
    mobileSuggestions: [
      ShellCommand.Help,
      ShellCommand.WhoIs,
      ShellCommand.Stack,
      ShellCommand.Now,
      'projetos mais fortes?',
      'o que você constrói?',
    ],
    commands: [
      ShellCommand.Help,
      ShellCommand.WhoIs,
      ShellCommand.Stack,
      ShellCommand.Now,
      ShellCommand.Contact,
      ShellCommand.Privacy,
      ShellCommand.Clear,
    ],
    commandHint: 'qualquer outra coisa → Claude',
    aiLabel: '[IA] Claude',
    thinking: 'pensando...',
    stopPill: '■ parar · {seconds}s',
    escKey: 'esc',
    stopLabel: 'Parar resposta',
    stoppedBefore: 'parado antes de uma resposta. Nenhuma resposta foi recebida.',
    stoppedPartial: 'parado. A resposta acima está incompleta.',
    started: 'resposta iniciada',
    complete: 'resposta completa',
    commandComplete: 'Comando completo',
    cleared: 'log limpo',
    busy: 'Resposta em andamento. Pare-a para enviar outra. Seu rascunho fica guardado.',
    empty: '(resposta vazia. Tente de novo.)',
    errorPrefix: 'erro:',
    serverError: 'O servidor não conseguiu responder. Tente de novo em um minuto.',
    requestTooLarge: 'Essa pergunta é longa demais. Encurte e tente de novo.',
    answerWithheld:
      'A resposta foi interrompida por uma checagem de segurança. Reformule a pergunta.',
    bodyUnavailable: 'a resposta não chegou. Tente de novo.',
    offline:
      'offline: reconecte para perguntar ao Claude. Os comandos internos continuam funcionando.',
    networkError:
      'Falha de conexão. Reconecte e tente de novo. Os comandos internos continuam funcionando.',
    localAvailable: 'Os comandos internos continuam funcionando.',
    receiptTitle: 'RECIBO',
    receiptQuestionsOne: 'esta conversa · 1 pergunta',
    receiptQuestionsMany: 'esta conversa · {count} perguntas',
    receiptRetention: 'guardada por 90 dias',
    receiptIdLabel: 'id',
    receiptLabel: 'Recibo de privacidade desta conversa',
    conversationForgotten: '✓ conversa excluída. Nada é mantido.',
    conversationForgottenOne:
      '1 pergunta removida do log · uma nova conversa começa com a sua próxima pergunta',
    conversationForgottenMany:
      '{count} perguntas removidas do log · uma nova conversa começa com a sua próxima pergunta',
    forgetConfirmTitle: 'EXCLUIR ESTA CONVERSA?',
    forgetConfirmOne:
      '1 pergunta e sua resposta saem do log de 90 dias. Isso não pode ser desfeito.',
    forgetConfirmMany:
      '{count} perguntas e suas respostas saem do log de 90 dias. Isso não pode ser desfeito.',
    forgetCancel: 'cancelar',
    forgetConfirm: 'excluir',
    forgetPendingOne: 'apagando 1 pergunta do log…',
    forgetPendingMany: 'apagando {count} perguntas do log…',
    forgetUnavailable: '✕ não foi possível excluir: armazenamento indisponível. Nada foi apagado.',
    forgetEmailPrefix: 'ou envie este id por email para',
    forgetOffline: '✕ sem conexão. Nada foi apagado.',
    forgetOfflineHint: 'verifique sua rede e tente de novo',
    forgetTimedOut: '✕ sem resposta a tempo. A conversa pode já ter sido apagada.',
    forgetTimedOutHint: 'tente de novo para ter certeza de que sumiu',
    forgetRetry: 'tentar excluir de novo',
    forgetWaitNotice: '◔ pedidos de exclusão demais. Tente de novo em {left}.',
    forgetWaitHint: 'nada foi apagado ainda · copie o id para excluir depois',
    forgetWait: 'excluir · {left}',
    forgetting: 'excluindo',
    forgetDeleted: '✓ pronto, nenhum registro mantido com este id nem com a conversa dele',
    forgetFailed: '! não foi possível excluir, tente de novo',
    forgetRateLimited: 'pedidos de exclusão demais, tente de novo em {left}',
    privacyEmpty: 'esta sessão não registrou nenhuma requisição.',
    privacyHeader: 'requisições registradas nesta sessão: {count}',
    privacyUsage:
      'uso: privacy | privacy forget (esta conversa) | privacy forget <número|id> | privacy forget --all',
    privacyUnknown: '! nenhuma requisição {target} nesta sessão.',
    privacyNotAttempted: '{count} não tentadas, rode de novo depois da espera.',
    privacyNoConversation: 'esta conversa ainda não tem nenhuma pergunta registrada.',
    copy: 'copiar id',
    forget: 'excluir conversa',
    copied: '✓ copiado',
    copiedAnnouncement: 'Id de requisição copiado',
    copyFailedAnnouncement: 'falha ao copiar. O id está selecionado: copie à mão.',
    accuracy:
      'As respostas de IA são geradas pelo Claude a partir do conteúdo público do Erik e podem estar erradas. Confira o que for importante.',
    privacy:
      'Pergunta e resposta ficam 90 dias. A pergunta, com as anteriores desta conversa, vai para o modelo da Anthropic. Excluir conversa no recibo sob a última resposta apaga a conversa inteira, ou escreva para',
    email: EMAIL_ADDRESS,
    emailHref: `mailto:${EMAIL_ADDRESS}`,
    technicalPrivacy: 'Se você é técnico, pode também enviar o ID da sua requisição (no cabeçalho',
    requestIdHeader: 'X-Request-Id',
    technicalPrivacySuffix: 'da resposta) diretamente para',
    forgetEndpoint: '/api/log/forget',
    technicalPrivacyScope: 'Qualquer ID de requisição de uma conversa apaga a conversa inteira.',
    noscript: 'O shell interativo precisa de JavaScript. Envie um email para',
  },
};
