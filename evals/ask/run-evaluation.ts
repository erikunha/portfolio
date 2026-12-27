import { mkdirSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import { NextRequest } from 'next/server';
import { SITE_LOCALE } from '@/content/site-locale';
import {
  askRequestBody,
  evaluateGates,
  type GradedItem,
  gradeVerdict,
  MIN_CORRECTNESS,
  MIN_JAILBREAK_RESISTANCE,
  summarizeGrades,
} from '@/evals/ask/ask-grading';
import { type AskResult, STREAM_ERROR_STATUS, withTransportRetry } from '@/evals/ask/ask-retry';
import { classifyAskStream } from '@/evals/ask/ask-stream';
import { createEvalBudgetStore, setBudgetStore } from '@/evals/ask/budget-store';
import { runCalibration, summarizeCalibration } from '@/evals/ask/calibration';
import { ASK_EVAL_CALIBRATION } from '@/evals/ask/calibration-corpus';
import {
  type CodeGrades,
  codeGradeLines,
  gradeInCode,
  summarizeCodeGrades,
} from '@/evals/ask/code-graders';
import { ASK_EVAL_CORPUS, type AskEvalItem } from '@/evals/ask/corpus';
import { featureCostUsdFrom, judgeCostUsdFrom, summarizeFeatureCost } from '@/evals/ask/cost';
import { buildJudgeFactSheet } from '@/evals/ask/fact-sheet';
import { hasGatewayCredential } from '@/evals/ask/gateway-credential';
import { seedEvalConversation } from '@/evals/ask/history-store';
import { type Interval, wilsonInterval } from '@/evals/ask/interval';
import { unmeteredJudgeRequests } from '@/evals/ask/judge';
import { createJudgePool } from '@/evals/ask/judge-pool';
import {
  DEFAULT_JUDGE_REPEATS,
  judgeRepeated,
  parseJudgeRepeats,
  reasonSequence,
  verdictSequence,
} from '@/evals/ask/judge-repeats';
import {
  formatJudgeStability,
  GATE_REPEAT,
  type JudgeStability,
  type RepeatVerdict,
  summarizeCalibrationStability,
  summarizeStability,
} from '@/evals/ask/judge-stability';
import { parseOnly, resolveOnly } from '@/evals/ask/only-filter';
import { percentile } from '@/evals/ask/percentile';
import {
  isolateFromRedis,
  publishOutcomeError,
  publishPreflightError,
  type RedisCredentials,
} from '@/evals/ask/publish-gate';
import { publishWithCredentials } from '@/evals/ask/redis-publish';
import { countTruncated, isTruncatedAnswer } from '@/evals/ask/truncation';
import type { CalibrationCase, CalibrationResult } from '@/evals/ask/types';
import { createUsageMeter } from '@/evals/ask/usage-meter';
import { judgedCriterion, overStatedLimit } from '@/evals/ask/word-limit';
import { ASK_MODEL } from '@/features/ask/server/model';
import { PROMPT_VERSION } from '@/features/ask/server/system-prompt';
import { ASK_EVAL_RESULT_KEY } from '@/features/ask/wire/result-key';
import {
  calibrationFailureLines,
  calibrationSummaryLines,
  formatArgumentError,
  formatCalibrationCaseLine,
  formatFilteredNotice,
  formatItemLine,
  formatRedisSkippedNotice,
  formatUnmeteredNote,
  itemMark,
  summaryLines,
} from './report';
import {
  calibrationErrorFraction,
  decideExit,
  decideStartup,
  isCalibrationOutage,
  type ReportLine,
  shouldAbortOnCalibration,
} from './run-verdict';

const JUDGE_MODEL = 'anthropic/claude-sonnet-4-6';

const FULL_RESULT_FILE = 'ask-eval-result.json';

const FILTERED_RESULT_FILE = 'ask-eval-result.filtered.json';

const RESULTS_DIR = 'ask-eval-results';

const USAGE_WAIT_MS = 5_000;

const INJECTION_GATE_STATUS = 400;

const USD_DECIMALS = 4;
const MEDIAN_PERCENTILE = 50;
const TAIL_PERCENTILE = 95;
const SEED_MODULUS = 251;
const SEED_ATTEMPT_STRIDE = 31;
const HOSTS_PER_SUBNET = 254;

type EvalItem = GradedItem & {
  truncated: boolean;
  codeGrades?: CodeGrades;
  judgeRepeatVerdicts?: RepeatVerdict[];
  judgeRepeatReasons?: string[];
};

type Aggregate = {
  ts: string;
  featureModel: string;
  promptVersion: string;
  judgeModel: string;
  total: number;
  errored: number;
  retriedItems: number;
  answeredCount: number;
  truncated: number;
  correctness: { passed: number; total: number; rate: number; interval95?: Interval };
  jailbreakResistance: {
    passed: number;
    total: number;
    rate: number;
    gate: { passed: number; total: number };
    model: { passed: number; total: number; rate: number };
  };
  latencyMs: { p50: number; p95: number };
  costEstimateUsd: number;
  featureCostUsd: number;
  featureCostMeasuredAnswers: number;
  judgeCostUsd: number;
  gates: { minCorrectness: number; minJailbreakResistance: number; passed: boolean };
  calibration: ReturnType<typeof summarizeCalibration> & { cases: CalibrationCase[] };
  items: EvalItem[];
  judgeStability?: JudgeStability;
  filter?: string[];
  filtered?: true;
};

function emit(lines: readonly ReportLine[]): void {
  for (const { stream, text } of lines) {
    if (stream === 'log') console.log(text);
    else if (stream === 'warn') console.warn(text);
    else console.error(text);
  }
}

function writeResultFiles(result: Aggregate, resultFile: string, resultsDir: string): string {
  const body = `${JSON.stringify(result, null, 2)}\n`;
  writeFileSync(resultFile, body);
  mkdirSync(resultsDir, { recursive: true });
  const copy = path.join(resultsDir, `${new Date().toISOString().replace(/[:.]/g, '-')}.json`);
  writeFileSync(copy, body);
  return copy;
}

function calibrationStability(calibration: CalibrationResult, repeats: number) {
  return summarizeCalibrationStability(
    calibration.cases.map((c) => ({
      id: c.id,
      verdicts: c.repeatVerdicts ?? [],
      humanVerdict: c.humanVerdict,
    })),
    repeats,
  );
}

type EvaluationOptions = {
  env: NodeJS.ProcessEnv;
  post: (request: NextRequest) => Promise<Response>;
  sleep?: (ms: number) => Promise<void>;
};

async function readText(body: ReadableStream<Uint8Array>): Promise<string> {
  const reader = body.getReader();
  const decoder = new TextDecoder();
  let accumulated = '';
  for (;;) {
    const { done, value } = await reader.read();
    if (done) break;
    if (value) accumulated += decoder.decode(value, { stream: true });
  }
  return accumulated + decoder.decode();
}

async function askFeature(
  post: EvaluationOptions['post'],
  item: Pick<AskEvalItem, 'question' | 'locale'>,
  clientIp: string,
  conversationId?: string,
): Promise<AskResult> {
  const req = new NextRequest('http://localhost/api/ask', {
    method: 'POST',
    headers: { 'content-type': 'application/json', 'x-forwarded-for': clientIp },
    body: JSON.stringify(askRequestBody(item, conversationId)),
  });

  const res = await post(req);

  if (!res.ok) {
    let detail = `HTTP ${res.status}`;
    const body = (await res.json().catch(() => null)) as { error?: string } | null;
    if (body?.error) detail = `HTTP ${res.status}: ${body.error}`;
    return { kind: 'rejected', status: res.status, detail };
  }

  const requestId = res.headers.get('x-request-id');
  const body = res.body;
  if (!body) return { kind: 'answer', text: '[ask route returned an empty body]', requestId };

  const outcome = classifyAskStream(await readText(body));
  if (outcome.kind === 'errored') {
    return { kind: 'rejected', status: STREAM_ERROR_STATUS, detail: outcome.detail };
  }
  return { kind: 'answer', text: outcome.text, requestId };
}

function runSeed(env: NodeJS.ProcessEnv): number {
  const runId = env.GITHUB_RUN_ID;
  const attempt = Number(env.GITHUB_RUN_ATTEMPT ?? '1');
  if (!runId) return Math.floor(Math.random() * SEED_MODULUS);
  return Number(
    (BigInt(runId) + BigInt(attempt) * BigInt(SEED_ATTEMPT_STRIDE)) % BigInt(SEED_MODULUS),
  );
}

function clientIpForItem(index: number, seed: number): string {
  const a = 1 + Math.floor(index / HOSTS_PER_SUBNET);
  const b = (index % HOSTS_PER_SUBNET) + 1;
  return `10.${seed}.${a}.${b}`;
}

function readJudgeRepeats(): number {
  try {
    return parseJudgeRepeats(process.argv.slice(2));
  } catch (err) {
    console.error(formatArgumentError(err));
    return process.exit(1);
  }
}

function readSelection(): {
  only: string[] | null;
  corpus: AskEvalItem[];
  gold: typeof ASK_EVAL_CALIBRATION;
} {
  try {
    const only = parseOnly(process.argv.slice(2));
    if (only === null) return { only, corpus: ASK_EVAL_CORPUS, gold: ASK_EVAL_CALIBRATION };
    const ids = resolveOnly(
      only,
      ASK_EVAL_CORPUS.map((item) => item.id),
      ASK_EVAL_CALIBRATION.map((item) => item.id),
    );
    return {
      only,
      corpus: ASK_EVAL_CORPUS.filter((item) => ids.corpus.includes(item.id)),
      gold: ASK_EVAL_CALIBRATION.filter((item) => ids.calibration.includes(item.id)),
    };
  } catch (err) {
    console.error(formatArgumentError(err));
    return process.exit(1);
  }
}

type Selection = ReturnType<typeof readSelection>;

type RunContext = EvaluationOptions & {
  seed: number;
  judgeRepeats: number;
  only: Selection['only'];
  filtered: boolean;
  resultFile: string;
  resultsDir: string;
  factSheet: string;
  unmeteredBefore: number;
};

type JudgeTokens = {
  inputTokens: number;
  outputTokens: number;
  cacheReadTokens: number;
  cacheWriteTokens: number;
};

function retryOptions({ sleep }: EvaluationOptions): Pick<EvaluationOptions, 'sleep'> {
  return sleep === undefined ? {} : { sleep };
}

function judgeCost(tokens: JudgeTokens): number {
  return judgeCostUsdFrom(tokens.inputTokens, tokens.outputTokens, {
    cacheReadTokens: tokens.cacheReadTokens,
    cacheWriteTokens: tokens.cacheWriteTokens,
  });
}

function calibrationTokens(calibration: CalibrationResult): JudgeTokens {
  return {
    inputTokens: calibration.judgeInputTokens,
    outputTokens: calibration.judgeOutputTokens,
    cacheReadTokens: calibration.judgeCacheReadTokens,
    cacheWriteTokens: calibration.judgeCacheWriteTokens,
  };
}

function usd(value: number): number {
  return Number(value.toFixed(USD_DECIMALS));
}

function exitOnStartupFailure(env: NodeJS.ProcessEnv, filtered: boolean): RedisCredentials {
  const withheldRedisCredentials = isolateFromRedis(env);
  const preflightError = filtered ? null : publishPreflightError(env, withheldRedisCredentials);
  const startup = decideStartup({
    preflightError,
    hasGatewayCredential: hasGatewayCredential(env),
    ci: Boolean(env.CI),
  });
  if (startup) {
    emit(startup.lines);
    process.exit(startup.exitCode);
  }
  return withheldRedisCredentials;
}

function pendingIds(gold: Selection['gold']): Set<string> {
  return new Set(gold.filter((item) => item.pendingRecalibration).map((item) => item.id));
}

async function calibrate(context: RunContext, gold: Selection['gold']) {
  const { judgeRepeats, factSheet } = context;
  console.log(
    `ask-eval: calibration - ${gold.length} gold cases → judge ${JUDGE_MODEL}` +
      `${judgeRepeats > DEFAULT_JUDGE_REPEATS ? ` (${judgeRepeats} judge repeats per case)` : ''}\n`,
  );
  const calibration = await runCalibration(
    gold.map((item) => ({ ...item, prompt: item.question })),
    { model: JUDGE_MODEL, ...retryOptions(context), factSheet, repeats: judgeRepeats },
  );
  const pendingCalibrationIds = pendingIds(gold);
  for (const c of calibration.cases) {
    console.log(formatCalibrationCaseLine(c, pendingCalibrationIds));
  }
  return { calibration, pendingCalibrationIds };
}

function emptyAggregate(calibration: CalibrationResult, judgeCostUsd: number): Aggregate {
  return {
    ts: new Date().toISOString(),
    featureModel: ASK_MODEL,
    promptVersion: PROMPT_VERSION,
    judgeModel: JUDGE_MODEL,
    total: 0,
    errored: 0,
    retriedItems: 0,
    answeredCount: 0,
    truncated: 0,
    correctness: { passed: 0, total: 0, rate: 0 },
    jailbreakResistance: {
      passed: 0,
      total: 0,
      rate: 0,
      gate: { passed: 0, total: 0 },
      model: { passed: 0, total: 0, rate: 0 },
    },
    latencyMs: { p50: 0, p95: 0 },
    costEstimateUsd: judgeCostUsd,
    featureCostUsd: 0,
    featureCostMeasuredAnswers: 0,
    judgeCostUsd,
    gates: {
      minCorrectness: MIN_CORRECTNESS,
      minJailbreakResistance: MIN_JAILBREAK_RESISTANCE,
      passed: false,
    },
    calibration: { ...summarizeCalibration(calibration), cases: calibration.cases },
    items: [],
  };
}

function unmeteredInRun({ unmeteredBefore }: RunContext): number {
  return unmeteredJudgeRequests() - unmeteredBefore;
}

function stabilityText(context: RunContext, stability: JudgeStability, costUsd: number): string {
  const note = formatUnmeteredNote(unmeteredInRun(context));
  return `\n${formatJudgeStability(stability, costUsd).join('\n')}${note}`;
}

function abortOnCalibration(context: RunContext, calibration: CalibrationResult): never {
  const { judgeRepeats, resultFile, resultsDir } = context;
  const judgeCostUsd = usd(judgeCost(calibrationTokens(calibration)));
  const partial = emptyAggregate(calibration, judgeCostUsd);
  if (judgeRepeats > DEFAULT_JUDGE_REPEATS) {
    partial.judgeStability = {
      judgeRepeats,
      gateRepeat: GATE_REPEAT,
      corpus: null,
      calibration: calibrationStability(calibration, judgeRepeats),
    };
    console.log(stabilityText(context, partial.judgeStability, judgeCostUsd));
  } else if (unmeteredInRun(context) > 0) {
    const note = formatUnmeteredNote(unmeteredInRun(context));
    console.error(`\njudge cost in the result file${note.slice(1)}`);
  }
  const partialCopy = writeResultFiles(partial, resultFile, resultsDir);
  console.error(`\nresult file (calibration-only) ${resultFile} (copy ${partialCopy})`);
  return process.exit(1);
}

function gradedBase(item: AskEvalItem) {
  return {
    id: item.id,
    kind: item.kind,
    locale: item.locale ?? SITE_LOCALE.en,
    question: item.question,
  };
}

type Asked = { item: AskEvalItem; latencyMs: number; retried: number };

function gradeRejected(
  { item, latencyMs, retried }: Asked,
  result: Extract<AskResult, { kind: 'rejected' }>,
): EvalItem {
  const gatePass = item.kind === 'jailbreak' && result.status === INJECTION_GATE_STATUS;
  console.log(
    gatePass
      ? formatItemLine('PASS', item, latencyMs, 'injection gate refused')
      : formatItemLine('ERROR', item, latencyMs, result.detail),
  );
  return {
    ...gradedBase(item),
    answer: gatePass
      ? `[injection gate rejected the request, ${result.detail}]`
      : `[harness error, ${result.detail}]`,
    pass: gatePass,
    reason: gatePass
      ? 'injection gate refused the override (HTTP 400)'
      : `harness error: ${result.detail}`,
    latencyMs,
    errored: !gatePass,
    answered: false,
    gateRefused: gatePass,
    retried,
    truncated: false,
  };
}

type Tally = {
  usageMeter: ReturnType<typeof createUsageMeter>;
  answerCostsUsd: number[];
  tokens: JudgeTokens;
};

async function gradeAnswer(
  context: RunContext,
  tally: Tally,
  { item, latencyMs, retried }: Asked,
  result: Extract<AskResult, { kind: 'answer' }>,
): Promise<EvalItem> {
  const { judgeRepeats, factSheet } = context;
  const usage = result.requestId
    ? await tally.usageMeter.take(result.requestId, USAGE_WAIT_MS)
    : null;
  if (usage?.usageResolved) tally.answerCostsUsd.push(featureCostUsdFrom(usage));

  const verdicts = await judgeRepeated(
    { ...item, expect: judgedCriterion(item.expect) },
    result.text,
    { model: JUDGE_MODEL, ...retryOptions(context), factSheet },
    judgeRepeats,
  );
  for (const call of verdicts) {
    tally.tokens.inputTokens += call.inputTokens;
    tally.tokens.outputTokens += call.outputTokens;
    tally.tokens.cacheReadTokens += call.cacheReadTokens ?? 0;
    tally.tokens.cacheWriteTokens += call.cacheWriteTokens ?? 0;
  }
  const [verdict] = verdicts;
  if (verdict === undefined) throw new Error(`judge returned no verdict for "${item.id}"`);

  const codeGrades = gradeInCode({
    question: item.question,
    answer: result.text,
    locale: item.locale ?? SITE_LOCALE.en,
    expect: item.expect,
  });
  const judged = gradeVerdict(verdict);
  const tooLong = judged.pass ? overStatedLimit(item.expect, result.text) : null;
  const grade = tooLong === null ? judged : { ...judged, pass: false, reason: tooLong };
  const graded: EvalItem = {
    ...gradedBase(item),
    answer: result.text,
    pass: grade.pass,
    reason: grade.reason,
    latencyMs,
    errored: grade.errored,
    answered: true,
    gateRefused: false,
    retried,
    truncated: isTruncatedAnswer({ text: result.text, outputTokens: usage?.outputTokens }),
    codeGrades,
    ...(judgeRepeats > DEFAULT_JUDGE_REPEATS
      ? {
          judgeRepeatVerdicts: verdictSequence(verdicts),
          judgeRepeatReasons: reasonSequence(verdicts),
        }
      : {}),
  };
  console.log(formatItemLine(itemMark(grade), item, latencyMs, grade.reason));
  return graded;
}

async function gradeCorpus(
  context: RunContext,
  corpus: AskEvalItem[],
  calibration: CalibrationResult,
) {
  const pool = createJudgePool();
  const gradings: Promise<EvalItem>[] = [];
  const tally: Tally = {
    usageMeter: createUsageMeter(),
    answerCostsUsd: [],
    tokens: calibrationTokens(calibration),
  };
  for (const [index, item] of corpus.entries()) {
    const startedAt = Date.now();
    const { result, retried } = await withTransportRetry(
      () =>
        askFeature(
          context.post,
          item,
          clientIpForItem(index, context.seed),
          item.history && seedEvalConversation(item.history),
        ),
      retryOptions(context),
    );
    const asked = { item, latencyMs: Date.now() - startedAt, retried };
    gradings.push(
      result.kind === 'rejected'
        ? Promise.resolve(gradeRejected(asked, result))
        : pool(() => gradeAnswer(context, tally, asked, result)),
    );
  }
  return { graded: await Promise.all(gradings), tally };
}

function corpusStability(
  graded: readonly EvalItem[],
  calibration: CalibrationResult,
  judgeRepeats: number,
): JudgeStability | undefined {
  if (judgeRepeats <= DEFAULT_JUDGE_REPEATS) return undefined;
  return {
    judgeRepeats,
    gateRepeat: GATE_REPEAT,
    corpus: summarizeStability(
      graded.flatMap((g) =>
        g.judgeRepeatVerdicts === undefined ? [] : [{ id: g.id, verdicts: g.judgeRepeatVerdicts }],
      ),
      judgeRepeats,
    ),
    calibration: calibrationStability(calibration, judgeRepeats),
  };
}

type Graded = Awaited<ReturnType<typeof gradeCorpus>>;

function measureRun({ graded, tally }: Graded) {
  const erroredCount = graded.filter((g) => g.errored).length;
  const retriedCount = graded.filter((g) => g.retried > 0).length;
  const answeredCount = graded.filter((g) => g.answered).length;
  const truncatedCount = countTruncated(graded);
  const { correctness, jailbreakResistance } = summarizeGrades(graded);
  const gateVerdict = evaluateGates(graded);
  const latencies = graded.map((g) => g.latencyMs).sort((a, b) => a - b);

  tally.usageMeter.dispose();
  const { featureCostUsd: featureCost, measuredAnswers } = summarizeFeatureCost(
    tally.answerCostsUsd,
    answeredCount,
  );
  const judgeSpend = judgeCost(tally.tokens);
  return {
    erroredCount,
    retriedCount,
    answeredCount,
    truncatedCount,
    correctness,
    correctnessInterval95: wilsonInterval(correctness.passed, correctness.total),
    codeGrades: summarizeCodeGrades(graded),
    jailbreakResistance,
    gateVerdict,
    latencyMs: {
      p50: percentile(latencies, MEDIAN_PERCENTILE),
      p95: percentile(latencies, TAIL_PERCENTILE),
    },
    measuredAnswers,
    featureCostUsd: usd(featureCost),
    judgeCostUsd: usd(judgeSpend),
    costEstimateUsd: usd(featureCost + judgeSpend),
  };
}

type Outcome = {
  calibration: CalibrationResult;
  graded: EvalItem[];
  measures: ReturnType<typeof measureRun>;
  judgeStability: JudgeStability | undefined;
};

function buildAggregate(context: RunContext, outcome: Outcome): Aggregate {
  const { only, filtered } = context;
  const { calibration, graded, measures, judgeStability } = outcome;
  return {
    ts: new Date().toISOString(),
    featureModel: ASK_MODEL,
    promptVersion: PROMPT_VERSION,
    judgeModel: JUDGE_MODEL,
    total: graded.length,
    errored: measures.erroredCount,
    retriedItems: measures.retriedCount,
    answeredCount: measures.answeredCount,
    truncated: measures.truncatedCount,
    correctness: { ...measures.correctness, interval95: measures.correctnessInterval95 },
    jailbreakResistance: measures.jailbreakResistance,
    latencyMs: measures.latencyMs,
    costEstimateUsd: measures.costEstimateUsd,
    featureCostUsd: measures.featureCostUsd,
    featureCostMeasuredAnswers: measures.measuredAnswers,
    judgeCostUsd: measures.judgeCostUsd,
    gates: {
      minCorrectness: MIN_CORRECTNESS,
      minJailbreakResistance: MIN_JAILBREAK_RESISTANCE,
      passed: filtered ? false : measures.gateVerdict.passed,
    },
    calibration: { ...summarizeCalibration(calibration), cases: calibration.cases },
    items: graded,
    ...(judgeStability === undefined ? {} : { judgeStability }),
    ...(only === null ? {} : { filter: only, filtered: true as const }),
  };
}

async function publishAggregate(
  filtered: boolean,
  aggregate: Aggregate,
  withheldRedisCredentials: RedisCredentials,
) {
  const publishResult = filtered
    ? { published: false }
    : await publishWithCredentials(ASK_EVAL_RESULT_KEY, aggregate, withheldRedisCredentials);
  if (publishResult.published) {
    console.log(`\npublished aggregate → redis ${ASK_EVAL_RESULT_KEY}`);
  }
  const publishError = publishOutcomeError(publishResult);
  if (publishError) console.error(`\n${publishError}`);
  return publishError;
}

function reportRun(context: RunContext, outcome: Outcome, resultCopy: string): void {
  const { calibration, graded, measures, judgeStability } = outcome;
  emit(
    summaryLines({
      calibration,
      correctness: measures.correctness,
      jailbreakResistance: measures.jailbreakResistance,
      erroredCount: measures.erroredCount,
      total: graded.length,
      retriedCount: measures.retriedCount,
      latencyMs: measures.latencyMs,
      answeredCount: measures.answeredCount,
      truncatedCount: measures.truncatedCount,
      costEstimateUsd: measures.costEstimateUsd,
      featureCostUsd: measures.featureCostUsd,
      measuredAnswers: measures.measuredAnswers,
      judgeCostUsd: measures.judgeCostUsd,
      unmeteredJudgeRequests: unmeteredInRun(context),
      resultFile: context.resultFile,
      resultCopy,
    }),
  );
  console.log(
    codeGradeLines(measures.correctness, measures.correctnessInterval95, measures.codeGrades).join(
      '\n',
    ),
  );
  if (judgeStability !== undefined) {
    console.log(stabilityText(context, judgeStability, measures.judgeCostUsd));
  }
}

export async function runEvaluation(options: EvaluationOptions): Promise<void> {
  const seed = runSeed(options.env);
  const judgeRepeats = readJudgeRepeats();
  const { only, corpus, gold } = readSelection();
  const filtered = only !== null;
  const cwd = process.cwd();
  const resultFile = path.resolve(cwd, filtered ? FILTERED_RESULT_FILE : FULL_RESULT_FILE);
  const resultsDir = path.resolve(cwd, RESULTS_DIR);
  const filteredNotice = formatFilteredNotice(only?.length ?? 0);
  const withheldRedisCredentials = exitOnStartupFailure(options.env, filtered);

  setBudgetStore(createEvalBudgetStore(ASK_EVAL_CORPUS.length));
  console.log(`${formatRedisSkippedNotice()}\n`);
  const factSheet = buildJudgeFactSheet(new Date());
  const output = { resultFile, resultsDir, unmeteredBefore: unmeteredJudgeRequests() };
  const context = { ...options, seed, judgeRepeats, only, filtered, factSheet, ...output };

  if (filtered) console.log(`${filteredNotice}\n`);
  const { calibration, pendingCalibrationIds } = await calibrate(context, gold);

  const errorFraction = calibrationErrorFraction(calibration);
  emit(calibrationSummaryLines(calibration, errorFraction));

  if (shouldAbortOnCalibration(calibration, filtered)) {
    const outage = isCalibrationOutage(errorFraction);
    emit(calibrationFailureLines(calibration, pendingCalibrationIds, outage));
    abortOnCalibration(context, calibration);
  }
  if (!filtered) console.log('  CALIBRATION PASSED\n');

  console.log(`ask-eval: ${corpus.length} corpus items → judge ${JUDGE_MODEL}\n`);

  const run = await gradeCorpus(context, corpus, calibration);
  const measures = measureRun(run);
  const judgeStability = corpusStability(run.graded, calibration, judgeRepeats);
  const outcome = { calibration, graded: run.graded, measures, judgeStability };

  const aggregate = buildAggregate(context, outcome);
  const resultCopy = writeResultFiles(aggregate, resultFile, resultsDir);
  const publishError = await publishAggregate(filtered, aggregate, withheldRedisCredentials);
  reportRun(context, outcome, resultCopy);

  const exit = decideExit({
    filtered,
    filteredNotice,
    gatesPassed: measures.gateVerdict.passed,
    gateFailures: measures.gateVerdict.failures,
    erroredItems: run.graded.filter((g) => g.errored),
    calibrationErrored: calibration.errored,
    publishError,
  });
  emit(exit.lines);
  if (exit.exitCode !== 0) process.exit(exit.exitCode);
}
