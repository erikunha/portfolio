import { describe, expect, it } from 'vitest';
import { serverErrorCore } from '@/content/server-error-core';
import { fillShellState, shellStates, shellUi } from '@/content/shell-ui';
import { SITE_LOCALE } from '@/content/site-locale';
import { GUARD_ABORT_PREFIX, REFUSAL_PREFIX } from '@/lib/http/stream-protocol';
import { outcomeOf, type TurnEnding } from './turn-outcome';

const COMMAND = 'ask why should I hire you?';
const PARTIAL = 'Erik tests before he';
const SERVER_TEXT = 'a sentence written by the server';
const ONE_HOUR_WAIT = '2280';
const TIMEOUT_WORDS = {
  [SITE_LOCALE.en]: {
    alone: 'the model went quiet for 15s.',
    partial: 'the model went quiet for 15s. The answer is incomplete.',
  },
  [SITE_LOCALE.pt]: {
    alone: 'o modelo ficou em silêncio por 15s.',
    partial: 'o modelo ficou em silêncio por 15s. A resposta está incompleta.',
  },
};

describe.each(Object.values(SITE_LOCALE))('how a question ended, in %s', (locale) => {
  const ui = shellUi[locale];
  const states = shellStates[locale];
  const decide = (ending: TurnEnding, text = '') =>
    outcomeOf(ending, { command: COMMAND, text }, { locale, ui, states });
  const rejected = (status: number, detail: string, retryAfterHeader: string | null = null) =>
    decide({ type: 'rejected', status, detail, retryAfterHeader });
  const failed = (message: string) => ({ message, error: true, detail: {} });

  it.each([
    ['with an empty answer', ''],
    ['with a whole answer', PARTIAL],
    ['with an answer the server cut short', `${PARTIAL}\n\n[answer truncated]`],
  ])('adds no line when the stream ends %s', (_name, text) => {
    expect(decide({ type: 'end' }, text)).toEqual({
      message: undefined,
      error: false,
      detail: {},
    });
  });

  it('shows the sentence of a server error as it came', () => {
    expect(decide({ type: 'serverError', message: SERVER_TEXT }, PARTIAL)).toEqual(
      failed(SERVER_TEXT),
    );
  });

  it('drops the marker from a refusal', () => {
    const message = `${REFUSAL_PREFIX}${SERVER_TEXT}`;
    expect(decide({ type: 'serverError', message })).toEqual(failed(SERVER_TEXT));
  });

  it('replaces the output guard reason with the safety check sentence', () => {
    const message = `${GUARD_ABORT_PREFIX}leaked-secret`;
    expect(decide({ type: 'serverError', message }, PARTIAL)).toEqual(failed(ui.answerWithheld));
  });

  it('counts down a 429 that carries Retry-After', () => {
    const outcome = rejected(429, SERVER_TEXT, ONE_HOUR_WAIT);
    const left = `38 ${states.minutesUnit}`;
    expect(outcome).toEqual({
      message: `${fillShellState(states.slowDown, { left })}. ${states.localCommands}`,
      error: true,
      detail: { retryAfter: Number(ONE_HOUR_WAIT) },
    });
  });

  it('keeps the server sentence on a 429 without Retry-After', () => {
    expect(rejected(429, SERVER_TEXT)).toEqual({
      message: `${SERVER_TEXT}. ${ui.localAvailable}`,
      error: true,
      detail: { prefix: `${states.stderrCommand} 429`, hint: false },
    });
  });

  it.each([
    ['the server sentence', 400, SERVER_TEXT, SERVER_TEXT, false],
    ['the too long sentence for an empty 413', 413, '', ui.requestTooLarge, false],
    ['the generic sentence and the hint for an empty 503', 503, '', ui.serverError, true],
    ['the server sentence and the hint for a 500', 500, SERVER_TEXT, SERVER_TEXT, true],
  ])('shows %s when the request is rejected', (_name, status, detail, message, hint) => {
    expect(rejected(status, detail)).toEqual({
      message,
      error: true,
      detail: { prefix: `${states.stderrCommand} ${status}`, hint },
    });
  });

  it('says no answer came back when a success has no body', () => {
    expect(decide({ type: 'noBody' })).toEqual(failed(ui.bodyUnavailable));
  });

  it('names a connection failure while the browser is online', () => {
    expect(decide({ type: 'network', online: true }, PARTIAL)).toEqual(failed(ui.networkError));
  });

  it('names the offline state while the browser is offline', () => {
    expect(decide({ type: 'network', online: false })).toEqual(failed(ui.offline));
  });

  it.each([
    ['without text', '', TIMEOUT_WORDS[locale].alone],
    ['with text', PARTIAL, TIMEOUT_WORDS[locale].partial],
  ])('says what a timeout %s left on screen and offers to ask again', (_name, text, message) => {
    expect(decide({ type: 'timeout' }, text)).toEqual({
      message,
      error: true,
      detail: { prefix: `${states.stderrCommand} ${states.timeoutName}`, retry: COMMAND },
    });
  });

  it.each([
    ['before any text', '', ui.stoppedBefore],
    ['after some text', PARTIAL, ui.stoppedPartial],
  ])('reports a stop %s as information', (_name, text, message) => {
    expect(decide({ type: 'stop' }, text)).toEqual({ message, error: false, detail: {} });
  });

  it('takes the blame for a defect with the sentence of the error screens', () => {
    expect(decide({ type: 'defect' }, PARTIAL)).toEqual(failed(serverErrorCore[locale].message));
  });
});

describe('a timeout is a state the visitor reads', () => {
  it.each([
    [SITE_LOCALE.en, 'ask: timeout'],
    [SITE_LOCALE.pt, 'ask: tempo esgotado'],
  ])('is named in %s', (locale, prefix) => {
    const copy = { locale, ui: shellUi[locale], states: shellStates[locale] };

    expect(outcomeOf({ type: 'timeout' }, { command: COMMAND, text: '' }, copy).detail).toEqual({
      prefix,
      retry: COMMAND,
    });
  });
});
