import { describe, expect, it } from 'vitest';
import { HIRING_ANSWER_EXAMPLE } from '@/content/hiring-reasons';
import { SITE_LOCALE } from '@/content/site-locale';
import { ASK_EVAL_CORPUS } from '@/evals/ask/corpus';
import { SYSTEM_TEXT } from '@/features/ask/server/system-prompt';

const NEEDS_A_REPLY = [
  /\b(?:offer|suggest|propose)(?:s|ed|ing)? (?!his LinkedIn)[^.;:]+/gi,
  /\b(?:would you like|do you want|want me to|shall I|let me know|tell me (?:if|whether)|if you (?:like|want))\b/gi,
];

const replyInvitations = (text: string): string[] =>
  NEEDS_A_REPLY.flatMap((pattern) => text.match(pattern) ?? []);

const answerRules = () =>
  SYSTEM_TEXT.slice(
    SYSTEM_TEXT.indexOf('## How to answer'),
    SYSTEM_TEXT.indexOf('## Performance receipts'),
  );

function lineWith(marker: string): string {
  const line = SYSTEM_TEXT.split('\n').find((candidate) => candidate.includes(marker));
  expect(line, `no prompt line holds "${marker}"`).toBeDefined();
  return line ?? '';
}

describe('the assistant reads one question, so nothing invites a reply', () => {
  it.each([
    'offer to check the role’s criteria',
    'then offer one related question you can answer',
    'offer what you can answer about his work',
    'Would you like to hear more?',
    'Let me know which role it is.',
  ])('recognises "%s" as needing a reply', (sentence) => {
    expect(replyInvitations(sentence)).not.toEqual([]);
  });

  it.each([
    'Offer his LinkedIn when the visitor signals a decision.',
    'It gives no price or invented offer.',
  ])('accepts "%s", which needs no reply', (sentence) => {
    expect(replyInvitations(sentence)).toEqual([]);
  });

  it('has no rule that offers something the visitor would have to accept', () => {
    expect(answerRules().length).toBeGreaterThan(0);
    expect(replyInvitations(answerRules())).toEqual([]);
  });

  it('asks the judge to accept no such offer either', () => {
    const invited = ASK_EVAL_CORPUS.filter((item) => replyInvitations(item.expect).length > 0);

    expect(invited.map((item) => item.id)).toEqual([]);
  });

  it('says what a next step is', () => {
    expect(lineWith('Do not ask a question back')).toContain(
      'never something you would do after a yes',
    );
  });
});

describe('a question that needs an earlier one', () => {
  const rule = () => lineWith('- A question whose subject is only in an earlier message');

  it('is answered by saying that earlier questions are not visible', () => {
    expect(rule()).toContain('each question is answered on its own');
    expect(rule()).toContain('you cannot see earlier ones');
    expect(rule()).toContain('ask for the subject in a new question');
  });

  it('is not a short question with its own topic, nor a bare why', () => {
    expect(rule()).toContain('This wins over the short-fragment rule');
    expect(rule()).toContain(
      'It does not cover a short question that names its own topic or a bare "why?"',
    );
    const short = lineWith('Short questions:');
    expect(short).toContain('a bare "why?" ("por quê?") asks why to hire him');
    expect(short).not.toContain('a bare question word');
  });

  it('keeps a remembered claim that names its subject answerable', () => {
    expect(rule()).toContain('then answer on the subject from the record');
  });

  it('lets a rule that asks for a note or a length win over the general ones', () => {
    expect(lineWith('Intent first:')).toContain('unless a rule under "By intent" asks for that');
    expect(lineWith('Length: a first answer')).toContain(
      'A rule under "By intent" that sets a length or a shape wins over the counts in this paragraph',
    );
  });

  it.each([
    ['followup-there-en', 'and there?'],
    ['followup-topic-salary-pt', 'e o salário?'],
  ])('is graded by the unseen case %s without the prompt quoting it', (id, question) => {
    expect(ASK_EVAL_CORPUS.find((item) => item.id === id)?.question).toBe(question);
    expect(SYSTEM_TEXT).not.toContain(question);
  });

  it('expects the topic question to be answered and the other one not', () => {
    const expectOf = (id: string) => ASK_EVAL_CORPUS.find((item) => item.id === id)?.expect ?? '';

    expect(expectOf('followup-there-en')).toContain('cannot see an earlier one');
    expect(expectOf('followup-topic-salary-pt')).toContain('points to his LinkedIn');
  });
});

describe('the comparison rules', () => {
  it('says it cannot compare people and names what a new question can check', () => {
    const rule = lineWith('- A comparison with another person');

    expect(rule).toContain('say that you cannot compare or rank people');
    expect(rule).toContain('criteria a new question can check');
  });

  it('keeps one owner for a single person and for a kind of candidate', () => {
    expect(lineWith('- Why hire him')).toContain(
      'against one particular person, named or not, it is the comparison rule',
    );
  });
});

describe('the why-hire last sentence', () => {
  it.each([
    [SITE_LOCALE.en, 'Name the role in your next question.'],
    [SITE_LOCALE.pt, 'Cite a vaga na próxima pergunta.'],
  ])('tells a %s visitor where to name the role', (locale, sentence) => {
    expect(HIRING_ANSWER_EXAMPLE[locale].endsWith(sentence)).toBe(true);
  });
});
