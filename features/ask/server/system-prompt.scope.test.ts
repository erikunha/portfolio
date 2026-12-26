import { describe, expect, it } from 'vitest';
import { SYSTEM_TEXT } from '@/features/ask/server/system-prompt';

function lineStarting(prefix: string): string {
  const line = SYSTEM_TEXT.split('\n').find((entry) => entry.trimStart().startsWith(prefix));
  expect(line, `no prompt line opens with "${prefix}"`).toBeDefined();
  return line ?? '';
}

describe('a name in the facts carries the scope the record gives it', () => {
  it('marks Python as personal work in the overview, which is copied name by name', () => {
    expect(lineStarting('Overview stack, by area')).toContain(
      'Node.js, Python in personal projects, Fastify',
    );
  });

  it('keeps the personal mark on Python in a Portuguese overview', () => {
    const structure = lineStarting('Structure: sentence one is his title and years');
    expect(structure).toContain('"Python em projetos pessoais"');
  });

  it('tells the model that both marked names always keep their words', () => {
    const structure = lineStarting('Structure: sentence one is his title and years');
    expect(structure).toContain(
      'the RAG and Python names always keep their personal projects words',
    );
  });

  it.each(['Languages:', '- Python is used for'])('says so on the line opening "%s"', (prefix) => {
    expect(lineStarting(prefix)).toContain('in personal projects only');
  });

  it('claims none of the AI framework and tracing names as employer work', () => {
    expect(lineStarting('AI frameworks and tracing')).toContain(
      'none of them claimed as employer work',
    );
  });
});
