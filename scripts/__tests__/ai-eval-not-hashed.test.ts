import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import ts from '@typescript/typescript6';
import { describe, expect, it } from 'vitest';
import { AI_EVAL_CLASSIFICATION } from '../ci/ai-eval-inputs.ts';

const { heldByThePromptBaseline, cannotChangeAnAnswer } = AI_EVAL_CLASSIFICATION;
const NOT_HASHED = [...heldByThePromptBaseline, ...Object.values(cannotChangeAnAnswer).flat()];
const RENDERED =
  'reaches the model in the prompt, which the baseline pins, and the judge only by a field the prompt renders';
const VALIDATES = 'checks the shape of a value and writes none';
const REFUSES = 'can only refuse a request, which errors the item and fails the run';
const SETTLES = 'releases or settles a spend reservation once the outcome is fixed';
const STORE = 'chooses where the spend is counted';
const RECORDS = 'records or logs, and writes nothing into the model request or the answer';
const STATUS = 'names a status code, and the run passes a refusal only on its own literal 400';
const LABEL = 'names a failure for the log';
const RESPONSE = 'builds the response of a request already refused';
const ENVIRONMENT = 'reads the deployment environment, which no content hash can cover';
const COST = 'counts tokens or money for the printed cost';
const FIGURE = 'computes a figure the report prints, and the gates read only the graded items';
const SCHEDULE = 'bounds how many judge calls run at once, not what any of them asks';
const PUBLISH = 'publishes a finished result, and can fail a run but never pass one';
const CREDENTIAL = 'says whether a credential exists, and CI fails without one';
const REPORTED = 'grades a retired claim that the report shows and that fails no item';

const JUDGE_DATE =
  'writes the date the judge is told, which differs on every run; lib/time/time.utc-day.test.ts pins its format';
const UNIT = 'a unit of time, pinned by lib/time/time.test.ts';
const UNREAD = 'neither the route nor the run reads it';

const PRINTED = 'formats a line the run prints';
const SEEDED = 'shapes the turns production stores, which the run replaces with the corpus history';

const WHY_IT_CANNOT_MATTER: Record<string, Record<string, readonly string[]>> = {
  'evals/ask/report.ts': {
    [PRINTED]: [
      'formatFilteredNotice',
      'formatRedisSkippedNotice',
      'formatArgumentError',
      'formatCalibrationCaseLine',
      'calibrationSummaryLines',
      'calibrationFailureLines',
      'itemMark',
      'formatItemLine',
      'formatUnmeteredNote',
      'summaryLines',
    ],
  },
  'evals/ask/code-graders.ts': {
    [REPORTED]: ['gradeInCode', 'summarizeCodeGrades', 'codeGradeLines'],
  },
  'lib/time/time.ts': {
    [JUDGE_DATE]: ['utcDay'],
    [UNIT]: [
      'MS_PER_SECOND',
      'SECONDS_PER_MINUTE',
      'MINUTES_PER_HOUR',
      'HOURS_PER_DAY',
      'MS_PER_MINUTE',
      'SECONDS_PER_HOUR',
      'MS_PER_HOUR',
      'MINUTES_PER_DAY',
    ],
    [UNREAD]: ['pad2', 'utcClock', 'isoWeek'],
  },
  'content/ask-eval-runs.ts': {
    [RENDERED]: [
      'MIGRATION_CI_EVAL_RUN',
      'LATEST_CI_EVAL_RUN',
      'COST_PER_ANSWER_BEFORE',
      'COST_PER_ANSWER_AFTER',
      'askCostRange',
      'askCostStat',
      'askEvalFigures',
      'askEvalScored',
    ],
  },
  'content/ask-facts.ts': { [RENDERED]: ['OVERVIEW_STACK_LINE_PT', 'askFacts'] },
  'content/brand.ts': { [RENDERED]: ['SHELL_USER', 'SHELL_PROMPT', 'brandByLocale'] },
  'content/community.ts': { [RENDERED]: ['communityEvent', 'communityRoleSentence'] },
  'content/company-link.ts': { [RENDERED]: ['OPENS_IN_NEW_TAB', 'companyLinkCopy'] },
  'content/contact-copy.ts': { [RENDERED]: ['contactCopy'] },
  'content/contact-types.ts': { [RENDERED]: ['ContactContentSchema'] },
  'content/credentials.ts': {
    [RENDERED]: [
      'credentials',
      'SCHEMA_CREDENTIAL_CATEGORY',
      'credentialSchemaOrg',
      'institutionAddress',
      'careerCredentials',
      'localizedCredentials',
    ],
  },
  'content/education.ts': { [RENDERED]: ['education', 'educationTags'] },
  'content/eq.schema.ts': {
    [RENDERED]: [
      'EQ_TEMPLATE_TOKENS',
      'EQ_DEFAULT_PEAK_Q',
      'EQ_MIN_BAR_COUNT',
      'EQ_MAX_BAR_COUNT',
      'EqBandSchema',
      'EqSpectrumSchema',
    ],
  },
  'content/experience-detail.ts': { [RENDERED]: ['experienceDetail'] },
  'content/git-log.ts': {
    [RENDERED]: [
      'gitLog',
      'companyUrlFor',
      'careerCopy',
      'WORK_MODE_LABELS',
      'workModeLabel',
      'careerEntries',
    ],
  },
  'content/hiring-reasons.ts': { [RENDERED]: ['HIRING_REASONS', 'HIRING_ANSWER_EXAMPLE'] },
  'content/hottest-takes.ts': {
    [RENDERED]: [
      'hottestTakes',
      'homeTakes',
      'designSystemTake',
      'designSystemOpinionConfig',
      'hottestTakesConfig',
    ],
  },
  'content/open-roles.ts': { [RENDERED]: ['OPEN_ROLE_TOKENS', 'OPEN_ROLES_SENTENCE'] },
  'content/projects.ts': { [RENDERED]: ['projectPresentation', 'projects'] },
  'content/reading-paths.ts': { [RENDERED]: ['READING_PATHS', 'CV_LINK_LABEL'] },
  'content/reload-loss-notice.ts': { [RENDERED]: ['reloadLossNotice'] },
  'content/retry-action.ts': { [RENDERED]: ['retryAction'] },
  'content/schema-primitives.ts': {
    [VALIDATES]: ['CompanyUrlSchema', 'LocalizedTextSchema', 'SectionTextSchema'],
  },
  'content/schemas.ts': {
    [VALIDATES]: [
      'EQ_TEMPLATE_TOKENS',
      'SectionRegistrySchema',
      'SocialSchema',
      'HeroContentSchema',
      'AboutContentSchema',
      'ProjectSchema',
      'PerfReceiptSchema',
      'MeasuredSchema',
      'TAKE_PLACEMENT',
      'HottestTakeSchema',
      'ResponsibilitySchema',
      'GUITAR_SIGNAL_BAR_COUNT',
      'GUITAR_SIGNAL_LABEL_TOKENS',
      'GuitarRigSchema',
      'GuitarPresentationSchema',
      'UnknownsSchema',
      'CredentialSchema',
      'CareerCopySchema',
      'CareerCredentialsSchema',
      'CommunityEventSchema',
      'ContextFactsSchema',
      'ProfileSchema',
      'EducationSchema',
      'CONFIDENTIAL_COMPANY',
      'GitCommitSchema',
      'BrandSchema',
      'HeroClientContentSchema',
      'DmesgLineSchema',
      'AskFactsSchema',
    ],
  },
  'content/section-registry.ts': {
    [RENDERED]: [
      'SECTIONS',
      'SECTION_DOCKS',
      'SECTION_ICONS',
      'SECTION_ID',
      'SECTION_NAV',
      'SECTION_REGISTRY',
      'localizedSectionLabel',
      'sectionPath',
    ],
  },
  'content/unknowns.ts': { [RENDERED]: ['unknowns'] },
  'content/work-scope.ts': { [RENDERED]: ['WORK_SCOPE_SENTENCE', 'WORK_SCOPE'] },
  'evals/ask/budget-store.ts': { [STORE]: ['setBudgetStore', 'createEvalBudgetStore'] },
  'evals/ask/cost.ts': {
    [COST]: [
      'PRICING_USD_PER_MTOK',
      'featureCostUsdFrom',
      'judgeCostUsdFrom',
      'APPROX_TYPICAL_FEATURE_INPUT_TOKENS',
      'APPROX_FEATURE_OUTPUT_TOKENS',
      'summarizeFeatureCost',
    ],
  },
  'evals/ask/gateway-credential.ts': { [CREDENTIAL]: ['hasGatewayCredential'] },
  'evals/ask/interval.ts': { [FIGURE]: ['wilsonInterval'] },
  'evals/ask/judge-pool.ts': { [SCHEDULE]: ['JUDGE_CONCURRENCY', 'createJudgePool'] },
  'evals/ask/judge-stability.ts': {
    [FIGURE]: [
      'GATE_REPEAT',
      'summarizeStability',
      'summarizeCalibrationStability',
      'formatJudgeStability',
    ],
  },
  'evals/ask/percentile.ts': { [FIGURE]: ['percentile'] },
  'evals/ask/publish-gate.ts': {
    [PUBLISH]: [
      'EVAL_PUBLISH_ENV',
      'EVAL_PUBLISH_VALUE',
      'isPublishEnabled',
      'isolateFromRedis',
      'restoreRedisCredentials',
      'dropRedisCredentials',
      'publishPreflightError',
      'publishOutcomeError',
    ],
  },
  'evals/ask/redis-publish.ts': {
    [PUBLISH]: ['publishAggregate', 'publishWithCredentials', 'readAggregate'],
  },
  'evals/ask/retired-claims.ts': {
    [REPORTED]: [
      'wordDigest',
      'withheldHits',
      'NAME_PHRASES',
      'DESCRIPTION_PHRASES',
      'stated',
      'RETIRED_CLAIMS',
    ],
  },
  'evals/ask/truncation.ts': { [FIGURE]: ['isTruncatedAnswer', 'countTruncated'] },
  'evals/ask/types.ts': { [VALIDATES]: ['CalibrationCaseSchema', 'CalibrationResultSchema'] },
  'evals/ask/usage-meter.ts': { [COST]: ['createUsageMeter'] },
  'features/ask/server/budget.ts': {
    [REFUSES]: ['MONTHLY_BUDGET_USD', 'getBudgetKey', 'getDailyBudgetKey', 'reserveBudget'],
    [STORE]: ['setBudgetStore'],
    [SETTLES]: [
      'settleBudget',
      'settleParams',
      'abandonSettleParams',
      'settleReservation',
      'abandonReservation',
    ],
  },
  'features/ask/server/daily-counter.ts': {
    [REFUSES]: ['MONTH_TTL_S', 'dailyCounterKey', 'incrementDailyCounter'],
  },
  'features/ask/server/decide-settlement.ts': { [SETTLES]: ['decideSettlement', 'chargedTokens'] },
  'features/ask/server/dedup.ts': {
    [SETTLES]: ['releaseIdenticalQuestion'],
    [REFUSES]: ['checkIdenticalQuestion'],
  },
  'features/ask/server/guard-count.ts': { [RECORDS]: ['countAskGuardFinding'] },
  'features/ask/server/input-reservation.ts': {
    [REFUSES]: ['estimateTokens', 'ASK_RESERVED_INPUT_TOKENS', 'askReservationCost'],
  },
  'features/ask/server/interaction-log.ts': {
    [RECORDS]: [
      'ASK_KV_TTL_S',
      'askLogKey',
      'markForgotten',
      'askConversationKey',
      'askTurnLinkKey',
      'linkAskTurn',
      'isConversationMember',
      'storedConversationId',
      'askLogDatesInTtl',
    ],
    [SEEDED]: ['isUsableTurn', 'readStoredTurns', 'persistAskInteraction'],
  },
  'features/ask/server/prompt-version.ts': { [RECORDS]: ['sha256Hex'] },
  'features/ask/server/redact-pii.ts': {
    [RECORDS]: ['EMAIL_PLACEHOLDER', 'PHONE_PLACEHOLDER', 'redactPii'],
  },
  'features/ask/server/refusal-count.ts': { [RECORDS]: ['countAskRefusal'] },
  'features/ask/server/stream-settlement.ts': {
    [SETTLES]: ['settleAskStream'],
    [RECORDS]: ['recordUnstartedAsk'],
    [SEEDED]: ['rememberTurn'],
  },
  'features/ask/server/system-prompt.ts': { [RENDERED]: ['SYSTEM_TEXT', 'PROMPT_VERSION'] },
  'features/ask/server/usage.ts': {
    [COST]: [
      'countAskTokens',
      'ASK_BUDGET_UNITS_PER_USD',
      'ASK_OUTPUT_UNITS_PER_TOKEN',
      'ASK_CACHE_WRITE_UNITS_PER_TOKEN',
      'askBudgetCost',
      'onAskUsage',
      'emitAskUsage',
    ],
  },
  'features/ask/wire/conversation-id.ts': {
    [REFUSES]: ['parseConversationId'],
    [RECORDS]: ['parseStoredConversationId'],
  },
  'features/ask/wire/failure-reason.ts': { [LABEL]: ['ASK_FAILURE_REASON'] },
  'features/ask/wire/pricing.ts': {
    [COST]: ['ASK_PRICING_USD_PER_MTOK', 'CACHE_PRICE_MULTIPLIER'],
  },
  'features/ask/wire/result-key.ts': { [PUBLISH]: ['ASK_EVAL_RESULT_KEY'] },
  'features/ask/wire/types.ts': {},
  'lib/env.ts': { [ENVIRONMENT]: ['env'] },
  'lib/http/http-status.ts': {
    [STATUS]: [
      'HTTP_OK',
      'HTTP_ACCEPTED',
      'HTTP_PAYLOAD_TOO_LARGE',
      'HTTP_TOO_MANY_REQUESTS',
      'HTTP_INTERNAL_SERVER_ERROR',
      'HTTP_SERVICE_UNAVAILABLE',
      'HTTP_STATUS',
    ],
  },
  'lib/http/with-timeout.ts': {
    [REFUSES]: ['SSR_REDIS_TIMEOUT_MS', 'ReadTimeoutError', 'withTimeout'],
  },
  'lib/log/log-error.ts': { [RECORDS]: ['errorText', 'clampLogContext', 'describeError'] },
  'lib/log/log.ts': { [RECORDS]: ['log'] },
  'lib/log/redact.ts': {
    [RECORDS]: [
      'MAX_CLEANED_CHARS',
      'withinCleaningLimit',
      'withoutCredentials',
      'withoutSecrets',
      'withoutCutTail',
      'withoutUrlQueries',
    ],
  },
  'lib/rate-limit/forget-limits.ts': {
    [REFUSES]: ['SESSION_REF_CAP', 'FORGET_WINDOW_REQUESTS', 'FORGET_WINDOW'],
  },
  'lib/rate-limit/rate-limit.ts': {
    [REFUSES]: [
      'getAskLimit',
      'getContactLimit',
      'getUnstoredSendAllowance',
      'getMcpLimit',
      'getHealthzLimit',
      'getLighthouseLimit',
      'getCspReportLimit',
      'getErrorLogLimit',
      'getErrorServerDailyLimit',
      'getCspCountDailyLimit',
      'getErrorLogDailyLimit',
      'getErrorLogIpDailyLimit',
      'getVitalsLimit',
      'getVitalsDailyLimit',
      'getVitalsIpDailyLimit',
      'getVitalsAutomatedDailyLimit',
      'getVitalsAutomatedIpDailyLimit',
      'getForgetLimit',
    ],
  },
  'lib/redis/redis-env.ts': { [ENVIRONMENT]: ['REDIS_ENV_PAIRS'] },
  'lib/redis/redis-skip-notice.ts': { [RECORDS]: ['noteRedisSkipped'] },
  'lib/redis/redis.ts': {
    [REFUSES]: [
      'REDIS_ENV_PAIRS',
      'RedisNotConfiguredError',
      'isRedisNotConfigured',
      'hasRedisCredentials',
      'getRedis',
    ],
  },
  'lib/server/after-response.ts': { [RECORDS]: ['afterResponse'] },
  'lib/server/client-ip.ts': { [REFUSES]: ['getClientIp'] },
  'lib/server/fallback-limit.ts': { [REFUSES]: ['createRefusalMemory', 'createFallbackLimiter'] },
  'lib/server/fetch-metadata.ts': { [REFUSES]: ['isCrossSiteRequest', 'isForeignRequest'] },
  'lib/server/ip-hash.ts': { [REFUSES]: ['hashIp'] },
  'lib/server/rate-limit-key.ts': { [REFUSES]: ['clientRateLimitKey'] },
  'lib/server/route.ts': {
    [RESPONSE]: ['withRequestEvent', 'ok', 'err', 'hasUnsupportedContentType', 'defineHandler'],
  },
};

const isExported = (statement: ts.Statement): boolean =>
  ts.canHaveModifiers(statement) &&
  (ts.getModifiers(statement) ?? []).some(({ kind }) => kind === ts.SyntaxKind.ExportKeyword);

function valueNames(statement: ts.Statement, source: ts.SourceFile): string[] {
  if (ts.isExportAssignment(statement)) return ['default'];
  if (ts.isExportDeclaration(statement)) {
    if (statement.isTypeOnly) return [];
    const { exportClause } = statement;
    if (!exportClause || !ts.isNamedExports(exportClause)) return ['*'];
    return exportClause.elements.filter((e) => !e.isTypeOnly).map((e) => e.name.text);
  }
  if (!isExported(statement)) return [];
  if (ts.isVariableStatement(statement)) {
    return statement.declarationList.declarations.map(({ name }) => name.getText(source));
  }
  const declaresAValue =
    ts.isFunctionDeclaration(statement) ||
    ts.isClassDeclaration(statement) ||
    ts.isEnumDeclaration(statement);
  return declaresAValue ? [statement.name?.text ?? 'default'] : [];
}

function exportsOf(file: string): string[] {
  const text = readFileSync(join(process.cwd(), file), 'utf8');
  const source = ts.createSourceFile(file, text, ts.ScriptTarget.Latest);
  return source.statements.flatMap((statement) => valueNames(statement, source));
}

describe('why each module the eval hash leaves out cannot change an answer or a verdict', () => {
  it('states a reason for every module the hash leaves out, and for no other', () => {
    expect(Object.keys(WHY_IT_CANNOT_MATTER).sort()).toEqual([...NOT_HASHED].sort());
  });

  it.each(Object.entries(WHY_IT_CANNOT_MATTER))(
    'states one for every export of %s',
    (file, why) => {
      expect(
        exportsOf(file).sort(),
        'give the new export its reason here, or hash the file in scripts/ci/ai-eval-inputs.ts',
      ).toEqual(Object.values(why).flat().sort());
    },
  );
});
