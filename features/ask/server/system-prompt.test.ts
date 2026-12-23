import { describe, expect, it } from 'vitest';
import { SYSTEM_TEXT } from '@/features/ask/server/system-prompt';

const FIVE_AREAS = ['backend', 'frontend', 'AI', 'testing', 'cloud'];
const STACK_LABELS = ['Stack by area:', 'Stack por área:'];
const lineStarting = (prefix: string) =>
  SYSTEM_TEXT.split('\n').find((line) => line.trimStart().startsWith(prefix));

describe('lib/ask/system-prompt overview rule', () => {
  it('fixes the overview shape: a labelled stack sentence with all five areas, in both languages', () => {
    const rule = lineStarting('- Who he is, or an overview');
    const structure = lineStarting('Structure: sentence one is his title and years');
    expect(rule, 'the overview rule line').toBeDefined();
    expect(structure, 'the overview structure line').toBeDefined();
    for (const label of STACK_LABELS) {
      expect(structure).toContain(label);
    }
    expect(structure).toContain('testing and cloud are two areas');
    expect(structure).toContain('backend, frontend, AI, testing and cloud, in that order');
  });

  it('lists the five areas whole in the facts line the rule points at', () => {
    const line = lineStarting('Overview stack, by area');
    expect(line).toBeDefined();
    for (const area of FIVE_AREAS) {
      expect(line).toContain(`${area} (`);
    }
  });
});
