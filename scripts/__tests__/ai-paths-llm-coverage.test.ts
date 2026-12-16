import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { aiDependencyVersions } from '../ci/detect-changes.ts';
import { AI_PATHS } from '../ci/detect-changes-paths.ts';

const covered = (file: string): boolean =>
  AI_PATHS.some((path) => (path.endsWith('/') ? file.startsWith(path) : file === path));

const LLM_PATH_FILES: Record<string, string[]> = {
  'the system prompt and the facts it renders': [
    'lib/ask/system-prompt.ts',
    'lib/ask/prompt-version.ts',
    'content/ask-facts.ts',
  ],
  'the model and AI Gateway configuration': ['lib/ask/model.ts', 'lib/ask/limits.ts'],
  'the /api/ask route and its stream': [
    'app/api/ask/route.ts',
    'lib/ask/stream.ts',
    'lib/http/stream-protocol.ts',
  ],
  'the terminal shell feature that calls it': [
    'components/client/InteractiveShell/InteractiveShell.tsx',
    'components/client/InteractiveShell/ask-request.ts',
    'components/client/InteractiveShell/useAskStream.ts',
    'components/client/InteractiveShell/settled-lines.ts',
  ],
  'the judge, fact sheet, corpus, calibration and runner': [
    'lib/eval/judge.ts',
    'lib/eval/fact-sheet.ts',
    'content/ask-eval-corpus.ts',
    'content/ask-eval-calibration.ts',
    'scripts/eval/ask-eval.ts',
  ],
};

describe('AI_PATHS covers everything the LLM path exercises', () => {
  it.each(Object.entries(LLM_PATH_FILES))('%s', (_name, files) => {
    expect(
      files.filter((file) => !covered(file)),
      'a file on the LLM path is outside AI_PATHS: a change to it neither arms ai nor changes the eval content hash',
    ).toEqual([]);
  });

  it('exists, so the list above cannot go stale unnoticed', () => {
    for (const file of Object.values(LLM_PATH_FILES).flat()) {
      expect(() => readFileSync(file), file).not.toThrow();
    }
  });
});

describe('AI_PATHS names the workflow that runs the eval', () => {
  it('covers ai-eval.yml, so a change to the eval workflow arms ai and changes the content hash', () => {
    expect(covered('.github/workflows/ai-eval.yml')).toBe(true);
  });

  it('leaves ci.yml out, so a CI change on a labelled pull request does not pay for an eval', () => {
    expect(covered('.github/workflows/ci.yml')).toBe(false);
  });
});

describe('the AI dependency versions that arm ai', () => {
  const versions = aiDependencyVersions(readFileSync('pnpm-lock.yaml', 'utf8'));

  it('include the AI SDK and the AI Gateway provider the repository resolves', () => {
    expect(versions.some((entry) => entry.startsWith('ai@'))).toBe(true);
    expect(versions.some((entry) => entry.startsWith('@ai-sdk/gateway@'))).toBe(true);
  });
});
