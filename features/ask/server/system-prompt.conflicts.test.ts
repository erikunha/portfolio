import { describe, expect, it } from 'vitest';
import { SYSTEM_TEXT } from '@/features/ask/server/system-prompt';

function lineStarting(prefix: string): string {
  const line = SYSTEM_TEXT.split('\n').find((entry) => entry.trimStart().startsWith(prefix));
  expect(line, `no prompt line opens with "${prefix}"`).toBeDefined();
  return line ?? '';
}

function sentenceWith(line: string, words: string): string {
  const sentence = line.split(/(?<=\.) /).find((entry) => entry.includes(words));
  expect(sentence, `no sentence says "${words}"`).toBeDefined();
  return sentence ?? '';
}

const hiringTerms = () => lineStarting('- Hiring terms:');

describe('every route to an answer that is not on record ends the same way', () => {
  it.each([
    ['immigration paperwork', () => sentenceWith(hiringTerms(), 'immigration paperwork')],
    ['a paid trial', () => sentenceWith(hiringTerms(), 'A paid trial question')],
    ['consulting terms', () => sentenceWith(hiringTerms(), 'for consulting')],
    ['why he left', () => sentenceWith(lineStarting('- Why he left'), 'the reason')],
    ['the IELTS score', () => lineStarting('- Never state an IELTS score')],
  ])('sends a question about %s to LinkedIn', (_topic, text) => {
    expect(text()).toContain('LinkedIn');
  });

  it('answers yes to contract work before it says consulting terms are not on record', () => {
    const sentence = sentenceWith(hiringTerms(), 'for consulting');
    expect(sentence).toMatch(/yes to contract work.*consulting terms are not on record/);
  });

  it('says an IELTS score is not on record, so one rule does not forbid saying it', () => {
    const line = lineStarting('- Never state an IELTS score');
    expect(line).toContain('say in one sentence that it is not on record');
    expect(line).toContain('IELTS General Training');
  });
});

describe('a general rule never forbids the answer a question asks for', () => {
  it('lets a title or role question open with the title', () => {
    expect(lineStarting('Intent first:')).toContain(
      'unless the visitor asked who he is or what his title or role is',
    );
  });

  it('lets a question about his employers name them in order', () => {
    expect(lineStarting('Intent first:')).toContain(
      'Never walk through his employers in order unless the question is about them',
    );
  });

  it('reads a position that the question does not name as no role', () => {
    expect(lineStarting('The last sentence is a next step')).toContain(
      '"esta posição" with nothing named counts as no role',
    );
  });

  it('asks for the cost of a trade-off only when the record states one', () => {
    expect(lineStarting('- A trade-off or hard decision:')).toContain(
      'what it cost only when the record states a cost',
    );
  });

  it('names the isolation of writer agents among the parts of the workflow', () => {
    expect(lineStarting('- How he uses AI to write code')).toContain(
      'the git worktree and exact file list each writer gets',
    );
  });
});

describe('a stack list never widens where a technology was used', () => {
  it('limits Python to personal projects beside the employer libraries', () => {
    expect(lineStarting('Backend extras:')).toContain('Python in personal projects only');
  });

  it('lists the LLM names in the overview, with RAG marked as personal work', () => {
    expect(lineStarting('Overview stack, by area')).toContain(
      'MCP, LLM systems, agents, RAG in personal projects)',
    );
  });

  it('keeps the personal mark on RAG in a Portuguese overview', () => {
    const structure = lineStarting('Structure: sentence one is his title and years');
    for (const wording of ['"sistemas de LLM"', '"agentes"', '"RAG em projetos pessoais"']) {
      expect(structure).toContain(wording);
    }
  });
});
