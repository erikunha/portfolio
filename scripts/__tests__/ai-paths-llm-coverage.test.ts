import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { aiDependencyVersions } from '../ci/detect-changes.ts';
import { AI_PATHS } from '../ci/detect-changes-paths.ts';

const covered = (file: string): boolean =>
  AI_PATHS.some((path) => (path.endsWith('/') ? file.startsWith(path) : file === path));

const LLM_PATH_FILES: Record<string, string[]> = {
  'the system prompt and the facts it renders': [
    'features/ask/server/system-prompt.ts',
    'features/ask/server/prompt-version.ts',
    'content/ask-facts.ts',
  ],
  'the model and AI Gateway configuration': [
    'features/ask/server/model.ts',
    'features/ask/wire/limits.ts',
  ],
  'the /api/ask route and its stream': [
    'app/api/ask/route.ts',
    'features/ask/server/stream.ts',
    'lib/http/stream-protocol.ts',
  ],
  'the terminal shell feature that calls it': [
    'features/ask/ui/InteractiveShell/InteractiveShell.client.tsx',
    'features/ask/ui/InteractiveShell/ask-request.ts',
    'features/ask/ui/InteractiveShell/useAskStream.client.ts',
    'features/ask/ui/InteractiveShell/settled-lines.ts',
  ],
  'the judge, fact sheet, corpus, calibration and runner': [
    'evals/ask/judge.ts',
    'evals/ask/fact-sheet.ts',
    'evals/ask/corpus.ts',
    'evals/ask/calibration-corpus.ts',
    'evals/ask/runner.ts',
  ],
};

describe('AI_PATHS covers everything the LLM path exercises', () => {
  it.each(Object.entries(LLM_PATH_FILES))('%s', (_name, files) => {
    expect(
      files.filter((file) => !covered(file)),
      'a file on the LLM path is outside AI_PATHS: a change to it arms no ai job and never reaches the eval content hash',
    ).toEqual([]);
  });

  it('exists, so the list above cannot go stale unnoticed', () => {
    for (const file of Object.values(LLM_PATH_FILES).flat()) {
      expect(() => readFileSync(file), file).not.toThrow();
    }
  });
});

describe('AI_PATHS names the workflow that runs the eval', () => {
  it('covers ai-eval.yml, so a change to the eval workflow arms ai', () => {
    expect(covered('.github/workflows/ai-eval.yml')).toBe(true);
  });

  it('covers the script that reads the eval markers, so a change to what pays arms ai', () => {
    expect(covered('scripts/ci/ai-eval-markers.sh')).toBe(true);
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
