import { execFileSync } from 'node:child_process';
import { copyFileSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import ts from '@typescript/typescript6';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { inheritedEnvWithIsolatedGit } from '@/__tests__/helpers/hermetic-git';
import { aiEvalHash, aiEvalInputFiles } from '../ci/ai-eval-hash.ts';
import {
  AI_EVAL_CLASSIFICATION,
  AI_EVAL_PAY_ENTRY,
  AI_EVAL_PROMPT_BASELINE,
} from '../ci/ai-eval-inputs.ts';
import { AI_PATHS } from '../ci/detect-changes-paths.ts';
import { importClosure, resolveSpecifier } from '../lib/import-closure.ts';

const SUBPROCESS_TEST_TIMEOUT_MS = 60_000;
const APPENDED = '\nexport const SCRATCH_EDIT = 1;\n';
const REPOSITORY = process.cwd();
const { shapesTheAnswer, decidesTheVerdict, heldByThePromptBaseline, cannotChangeAnAnswer } =
  AI_EVAL_CLASSIFICATION;

const VALIDATES_AND_WRITES_NO_VALUE: readonly string[] = [
  'content/schema-primitives.ts',
  'content/schemas.ts',
];

const carriesValues = (statement: ts.Statement): boolean =>
  ts.isImportDeclaration(statement)
    ? !statement.importClause?.isTypeOnly
    : ts.isExportDeclaration(statement) && !statement.isTypeOnly;

function valueImports(file: string): string[] {
  const text = readFileSync(join(REPOSITORY, file), 'utf8');
  return ts
    .createSourceFile(file, text, ts.ScriptTarget.Latest)
    .statements.filter(carriesValues)
    .flatMap((statement) => {
      const { moduleSpecifier } = statement as ts.ImportDeclaration;
      if (!moduleSpecifier) return [];
      const specifier = (moduleSpecifier as ts.StringLiteral).text;
      return resolveSpecifier(specifier, file, REPOSITORY) ?? [];
    });
}

type Edit = readonly [string, string, string | RegExp, string];

const CHANGES_THE_ANSWER_OR_THE_VERDICT: readonly Edit[] = [
  ['a fact in the rendered prompt', AI_EVAL_PROMPT_BASELINE, 'Raylu', 'Rayl'],
  ['a line of the prompt', AI_EVAL_PROMPT_BASELINE, '## How to answer', '## How you answer'],
  ['the model id', 'features/ask/server/model.ts', 'claude-haiku-5.5', 'claude-haiku-6'],
  ['a gateway option', 'features/ask/server/gateway-route.ts', "['anthropic']", "['bedrock']"],
  ['a provider option', 'features/ask/server/stream-answer.ts', "'disabled'", "'enabled'"],
  [
    'the output limit',
    'features/ask/wire/limits.ts',
    /ASK_MAX_OUTPUT_TOKENS = \d+/,
    'ASK_MAX_OUTPUT_TOKENS = 9',
  ],
  [
    'the message the route builds',
    'features/ask/server/conversation.ts',
    'Write only the answer',
    'Write the answer',
  ],
  ['a question', 'evals/ask/corpus.ts', /question: '/, "question: 'So, "],
  ['the judge prompt', 'evals/ask/judge.ts', 'strict evaluation judge', 'lenient judge'],
  [
    'the judge model',
    'evals/ask/run-evaluation.ts',
    'anthropic/claude-sonnet-4-6',
    'anthropic/claude-haiku-5.5',
  ],
  [
    'a gate threshold',
    'evals/ask/ask-grading.ts',
    'MIN_CORRECTNESS = 0.9',
    'MIN_CORRECTNESS = 0.8',
  ],
  [
    'a calibration threshold',
    'evals/ask/calibration.ts',
    'MIN_CALIBRATION_AGREEMENT = 0.85',
    'MIN_CALIBRATION_AGREEMENT = 0.5',
  ],
  [
    'a calibration verdict',
    'evals/ask/calibration-corpus.ts',
    'humanVerdict: false',
    'humanVerdict: true',
  ],
];

const APPENDED_TO_CODE_ON_THE_PATH: readonly (readonly [string, string])[] = [
  ['the route', 'app/api/ask/route.ts'],
  ['the request preflight', 'features/ask/server/preflight.ts'],
  ['the injection check', 'features/ask/server/injection.ts'],
  ['the output guard', 'features/ask/server/output-guard.ts'],
  ['the word hold', 'features/ask/server/word-hold.ts'],
  ['the truncation ending', 'features/ask/server/classify-finish.ts'],
  ['the answer stream', 'features/ask/server/stream-encoding.ts'],
  ['the error lines an answer ends with', 'content/ask-errors.ts'],
  ['the stall limit of the stream', 'content/shell-limits.ts'],
  ['the question length limit', 'lib/rate-limit/ask-limits.ts'],
  ['the stated word limit of an item', 'evals/ask/word-limit.ts'],
  ['the judge ground truth', 'evals/ask/fact-sheet.ts'],
  ['the verdict and exit rules of the run', 'evals/ask/run-verdict.ts'],
  ['the choice between a retry and a grade', 'evals/ask/ask-retry.ts'],
  ['the run selection, which can drop every gate', 'evals/ask/only-filter.ts'],
  ['the reader of the question bytes', 'lib/server/read-body.ts'],
  ['a judge fact the prompt does not state, the city', 'content/profile.ts'],
  ['a judge fact the prompt does not state, the titles', 'content/profile-title.ts'],
  ['a judge fact the prompt does not state, the contact address', 'content/social-urls.ts'],
  ['the module the run puts in place of server-only', 'scripts/eval/empty-module.ts'],
];

const CANNOT_CHANGE_AN_ANSWER: readonly (readonly [string, string])[] = [
  ['a contact form message', 'content/contact-copy.ts'],
  ['a content file behind the prompt, whose bytes the baseline holds', 'content/ask-facts.ts'],
  ['the prompt renderer, whose output the baseline holds', 'features/ask/server/system-prompt.ts'],
  ['a log pattern', 'lib/log/redact.ts'],
  ['the claims a code grader reports', 'evals/ask/retired-claims.ts'],
  ['the code grades the report shows', 'evals/ask/code-graders.ts'],
  ['the printed report', 'evals/ask/report.ts'],
  ['the cost count', 'evals/ask/cost.ts'],
  ['the date formats their own tests pin', 'lib/time/time.ts'],
  ['the spend budget', 'features/ask/server/budget.ts'],
  ['the rate limiter', 'lib/rate-limit/rate-limit.ts'],
  ['the Redis client', 'lib/redis/redis.ts'],
  ['the environment schema', 'lib/env.ts'],
  ['the settlement after an answer', 'features/ask/server/stream-settlement.ts'],
  ['the workflow', '.github/workflows/ai-eval.yml'],
  ['the Node version', '.nvmrc'],
  ['the compiler settings', 'tsconfig.json'],
  ['the compiler settings of the run', 'scripts/eval/tsconfig.eval.json'],
  ['the error page text', 'content/errors.ts'],
  ['the terminal text', 'content/shell-ui.ts'],
  ['the terminal client', 'features/ask/ui/InteractiveShell/turn-outcome.ts'],
  ['the MCP tools, which /api/ask does not call', 'lib/agent/mcp-tools.ts'],
];

describe('the inputs that make the eval paid again', {
  timeout: SUBPROCESS_TEST_TIMEOUT_MS,
}, () => {
  let copy = '';

  beforeAll(() => {
    copy = mkdtempSync(join(tmpdir(), 'ai-eval-pay-'));
    const files = new Set([
      ...importClosure([AI_EVAL_PAY_ENTRY], REPOSITORY),
      ...aiEvalInputFiles({ root: REPOSITORY }),
      ...CHANGES_THE_ANSWER_OR_THE_VERDICT.map(([, file]) => file),
      ...CANNOT_CHANGE_AN_ANSWER.map(([, file]) => file),
    ]);
    for (const file of files) {
      mkdirSync(dirname(join(copy, file)), { recursive: true });
      copyFileSync(join(REPOSITORY, file), join(copy, file));
    }
    const env = inheritedEnvWithIsolatedGit();
    execFileSync('git', ['init', '-q'], { cwd: copy, env });
    execFileSync('git', ['add', '-f', '.'], { cwd: copy, env });
  }, SUBPROCESS_TEST_TIMEOUT_MS);

  afterAll(() => {
    rmSync(copy, { recursive: true, force: true });
  });

  function hashAfter(file: string, edit: (text: string) => string) {
    const path = join(copy, file);
    const original = readFileSync(path, 'utf8');
    const edited = edit(original);
    expect(edited, `the edit of ${file} found nothing to change`).not.toBe(original);
    const before = aiEvalHash({ root: copy }).hash;
    writeFileSync(path, edited);
    const after = aiEvalHash({ root: copy }).hash;
    writeFileSync(path, original);
    return { before, after };
  }

  const append = (text: string) => `${text}${APPENDED}`;

  it.each(CHANGES_THE_ANSWER_OR_THE_VERDICT)(
    'pays again after a change of %s',
    (_name, file, find, replacement) => {
      const { before, after } = hashAfter(file, (text) => text.replace(find, replacement));
      expect(after).not.toBe(before);
    },
  );

  it.each(APPENDED_TO_CODE_ON_THE_PATH)('pays again after an edit of %s', (_name, file) => {
    const { before, after } = hashAfter(file, append);
    expect(after).not.toBe(before);
  });

  it.each(CANNOT_CHANGE_AN_ANSWER)('does not pay after an edit of %s', (_name, file) => {
    const { before, after } = hashAfter(file, append);
    expect(after).toBe(before);
  });

  it('pays for a new module on the path that no list classifies', () => {
    const module = join(copy, 'features/ask/server/answer-polish.ts');
    const model = join(copy, 'features/ask/server/model.ts');
    const original = readFileSync(model, 'utf8');
    writeFileSync(model, `${original}import './answer-polish';\n`);
    writeFileSync(module, 'export const A = 1;\n');
    execFileSync('git', ['add', module], { cwd: copy, env: inheritedEnvWithIsolatedGit() });
    const before = aiEvalHash({ root: copy }).hash;
    writeFileSync(module, 'export const A = 2;\n');
    expect(aiEvalHash({ root: copy }).hash).not.toBe(before);
    writeFileSync(model, original);
    execFileSync('git', ['rm', '-qf', module], { cwd: copy, env: inheritedEnvWithIsolatedGit() });
  });

  it('fails on a head without the prompt baseline, and calls a base without it other content', () => {
    const path = join(copy, AI_EVAL_PROMPT_BASELINE);
    const original = readFileSync(path, 'utf8');
    const head = aiEvalHash({ root: copy }).hash;
    rmSync(path);
    expect(() => aiEvalHash({ root: copy })).toThrow(AI_EVAL_PROMPT_BASELINE);
    expect(aiEvalHash({ root: copy, entryMayBeAbsent: true }).hash).not.toBe(head);
    writeFileSync(path, original);
  });

  function hashWithScripts(scripts: Record<string, string>): string {
    writeFileSync(join(copy, 'package.json'), JSON.stringify({ scripts }));
    return aiEvalHash({ root: copy }).hash;
  }

  it.each(['preask:eval', 'ask:eval', 'postask:eval'])(
    'pays again when the %s script changes',
    (name) => {
      const before = hashWithScripts({ [name]: 'tsx a.ts' });
      expect(hashWithScripts({ [name]: 'tsx a.ts --only x' })).not.toBe(before);
    },
  );

  it('does not pay when another script changes', () => {
    const before = hashWithScripts({ 'ask:eval': 'tsx a.ts', test: 'vitest' });
    expect(hashWithScripts({ 'ask:eval': 'tsx a.ts', test: 'vitest run' })).toBe(before);
  });
});

describe('the classification of what the eval runner imports', () => {
  const imported = importClosure([AI_EVAL_PAY_ENTRY], REPOSITORY);
  const classified: string[] = [
    ...shapesTheAnswer,
    ...decidesTheVerdict,
    ...heldByThePromptBaseline,
    ...Object.values(cannotChangeAnAnswer).flat(),
  ];

  it('says for every module whether it can change an answer or the verdict', () => {
    expect(
      imported.filter((file) => !classified.includes(file)),
      'add each file to one list of scripts/ci/ai-eval-inputs.ts: until then it counts as shaping the answer',
    ).toEqual([]);
  });

  it('keeps no entry for a module the runner stopped importing, and no file twice', () => {
    expect(classified.filter((file) => !imported.includes(file))).toEqual([]);
    expect(classified.filter((file, at) => classified.indexOf(file) !== at)).toEqual([]);
  });

  it('hashes every module listed as shaping the answer or deciding the verdict', () => {
    const inputs = aiEvalInputFiles({ root: REPOSITORY });
    const listed = [...shapesTheAnswer, ...decidesTheVerdict];
    expect(listed.filter((file) => !inputs.includes(file))).toEqual([]);
  });

  it('lets only the judge ground truth and the eval questions read content files the baseline holds', () => {
    const comparedWithThePrompt = [
      'evals/ask/calibration-corpus.ts',
      'evals/ask/corpus.ts',
      'evals/ask/fact-sheet.ts',
      'lib/format/ask-fact-format.ts',
      'lib/format/education-format.ts',
      'lib/format/employment-format.ts',
    ];
    const readers = aiEvalInputFiles({ root: REPOSITORY }).filter((file) =>
      valueImports(file).some(
        (module) =>
          module.startsWith('content/') &&
          (heldByThePromptBaseline as readonly string[]).includes(module) &&
          !VALIDATES_AND_WRITES_NO_VALUE.includes(module),
      ),
    );
    expect(
      readers.filter((file) => !comparedWithThePrompt.includes(file)),
      'the baseline holds a content file only as far as the prompt renders it: hash the file, or compare what this module reads with the prompt',
    ).toEqual([]);
  });

  it('pays only for files that also arm the ai jobs, so the workflow never skips an input', () => {
    const armed = (file: string) =>
      AI_PATHS.some((path) => (path.endsWith('/') ? file.startsWith(path) : file === path));
    const inputs = [...aiEvalInputFiles({ root: REPOSITORY }), AI_EVAL_PROMPT_BASELINE];
    expect(inputs.filter((file) => !armed(file))).toEqual([]);
  });
});
