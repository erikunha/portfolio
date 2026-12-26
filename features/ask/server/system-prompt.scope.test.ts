import { describe, expect, it } from 'vitest';
import { askFacts } from '@/content/ask-facts';
import { profile } from '@/content/profile';
import { buildJudgeFactSheet } from '@/evals/ask/fact-sheet';
import { SYSTEM_TEXT } from '@/features/ask/server/system-prompt';

function lineStarting(prefix: string): string {
  const line = SYSTEM_TEXT.split('\n').find((entry) => entry.trimStart().startsWith(prefix));
  expect(line, `no prompt line opens with "${prefix}"`).toBeDefined();
  return line ?? '';
}

const english = () => lineStarting('Overview stack, by area');
const portuguese = () => lineStarting('Overview stack in Portuguese');

describe('the overview stack is one ready sentence in each language', () => {
  it('groups the English names under the words that limit them', () => {
    expect(english()).toContain('Stack by area: backend (');
    expect(english()).toContain('Redis; in personal projects: Python)');
    expect(english()).toContain(
      'agents; in personal projects: LangChain, LangGraph, RAG; in self-study: LangSmith)',
    );
  });

  it('gives the Portuguese sentence already translated', () => {
    expect(portuguese()).toContain('Stack por área: backend (');
    expect(portuguese()).toContain('Redis; em projetos pessoais: Python)');
    expect(portuguese()).toContain(
      'sistemas de LLM, agentes; em projetos pessoais: LangChain, LangGraph, RAG; em estudo próprio: LangSmith)',
    );
    expect(portuguese()).toContain('testes (Playwright, Jest, Vitest)');
  });

  it('tells the model to copy the sentence, not to translate or regroup it', () => {
    const structure = lineStarting('Structure: sentence one is his title and years');
    expect(structure).toContain('copy, word for word, the ready sentence');
    expect(structure).toContain('"Stack by area:"');
    expect(structure).toContain('"Stack por área:"');
  });
});

describe('a name in the facts carries the scope the record gives it', () => {
  it.each(['Languages:', '- Python is used for'])('says so on the line opening "%s"', (prefix) => {
    expect(lineStarting(prefix)).toContain('in personal projects only');
  });

  it('claims none of the AI framework and tracing names as employer work', () => {
    expect(lineStarting('AI frameworks and tracing')).toContain(
      'none of them claimed as employer work',
    );
  });

  it('marks RAG as personal work among the focus areas of the roles he is open to', () => {
    expect(lineStarting('Open to: Full-Stack')).toContain('RAG in personal projects');
  });

  it('gives the judge no list that names them without their limits', () => {
    const sheet = buildJudgeFactSheet(new Date('2026-12-25T00:00:00Z'));
    expect(sheet).toContain(english());
    expect(sheet).not.toContain(profile.stackLine);
    expect(sheet).not.toContain(profile.aiLine);
  });
});

describe('a question the rules answer one way has no second order', () => {
  it('keeps personal details out of the not-on-record answer', () => {
    const record = askFacts.calibration.find((line) => line.startsWith('Not on record'));
    expect(record).toBeDefined();
    expect(record).not.toContain('personal details');
    expect(lineStarting('- Personal details (age')).toContain('not shared');
    expect(askFacts.calibration.find((line) => line.startsWith('Personal details'))).toContain(
      'names what can be answered about his work',
    );
  });

  it('drops the closing sentence of a why-hire answer the visitor wants in two lines', () => {
    expect(lineStarting('- Why hire him')).toContain('drop the closing sentence');
  });
});
