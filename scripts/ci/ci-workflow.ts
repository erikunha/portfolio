import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { parse } from 'yaml';

interface RunDefaults {
  shell?: string;
  workingDirectory?: string;
}

interface WorkflowStep {
  id?: string;
  name?: string;
  if?: string;
  uses?: string;
  run?: string;
  shell?: string;
  workingDirectory?: string;
  continueOnError: boolean;
  env: Record<string, string>;
}

interface JobContainer {
  image: string;
  options?: string;
}

interface JobService extends JobContainer {
  ports: string[];
}

interface WorkflowJob {
  id: string;
  container?: JobContainer;
  services: Record<string, JobService>;
  needs: string[];
  if?: string;
  matrixProjects: string[];
  matrixShards: Record<string, string[]>;
  defaults: RunDefaults;
  env: Record<string, string>;
  outputs: Record<string, string>;
  steps: WorkflowStep[];
}

export interface Workflow {
  jobs: Record<string, WorkflowJob>;
  order: string[];
  env: Record<string, string>;
  defaults: RunDefaults;
}

class UnsupportedWorkflowError extends Error {}

export interface StageWorkflowEnv {
  env: Record<string, string>;
  notReproduced: string[];
}

const WORKFLOW_SCOPE = 'workflow';
const EXPRESSION_OPEN = '${{';

const reproducible = (value: string): boolean => !value.includes(EXPRESSION_OPEN);

export function workflowEnvFor(workflow: Workflow, jobIds: readonly string[]): StageWorkflowEnv {
  const env: Record<string, string> = {};
  const notReproduced: string[] = [];
  const scopes: [string, Record<string, string>][] = [
    [WORKFLOW_SCOPE, workflow.env],
    ...jobIds.map((id): [string, Record<string, string>] => [id, workflow.jobs[id]?.env ?? {}]),
  ];
  for (const [scope, record] of scopes) {
    for (const [key, value] of Object.entries(record)) {
      if (reproducible(value)) env[key] = value;
      else notReproduced.push(`${scope}.${key}`);
    }
  }
  return { env, notReproduced };
}

const MATRIX_AXIS = 'project';
const MATRIX_INCLUDE = 'include';
const MATRIX_SHARD = 'shard';
const MATRIX_INCLUDE_KEYS = [MATRIX_AXIS, MATRIX_SHARD];

interface RawStep {
  id?: string;
  name?: string;
  if?: string | boolean;
  uses?: string;
  run?: string;
  shell?: string;
  with?: Record<string, unknown>;
  'working-directory'?: string;
  'continue-on-error'?: unknown;
  env?: Record<string, unknown>;
}

interface RawAction {
  inputs?: Record<string, { default?: unknown }>;
  runs?: { using?: string; steps?: RawStep[] };
}

export type ActionLoader = (path: string) => string;

interface RawDefaults {
  run?: { shell?: string; 'working-directory'?: string };
}

interface RawJob {
  container?: string | { image?: unknown; options?: unknown };
  services?: Record<string, { image?: unknown; options?: unknown; ports?: unknown }>;
  needs?: string | string[];
  if?: string | boolean;
  strategy?: { matrix?: Record<string, unknown> };
  defaults?: RawDefaults;
  env?: Record<string, unknown>;
  outputs?: Record<string, unknown>;
  steps?: RawStep[];
}

const WORKFLOW_KEYS = ['name', 'on', 'concurrency', 'permissions', 'jobs', 'env', 'defaults'];
const JOB_KEYS = [
  'name',
  'runs-on',
  'permissions',
  'timeout-minutes',
  'concurrency',
  'steps',
  'if',
  'needs',
  'env',
  'strategy',
  'outputs',
  'defaults',
  'container',
  'services',
];
const CONTAINER_KEYS = ['image', 'options'];
const SERVICE_KEYS = ['image', 'options', 'ports'];
const STRATEGY_KEYS = ['matrix', 'fail-fast'];
const STEP_KEYS = [
  'id',
  'name',
  'if',
  'uses',
  'with',
  'run',
  'shell',
  'working-directory',
  'continue-on-error',
  'timeout-minutes',
  'env',
];
const DEFAULTS_KEYS = ['run'];
const DEFAULTS_RUN_KEYS = ['shell', 'working-directory'];

function allowKeys(scope: string, value: object | undefined, allowed: string[]): void {
  const unknown = Object.keys(value ?? {}).filter((key) => !allowed.includes(key));
  if (unknown.length > 0) {
    throw new UnsupportedWorkflowError(
      `${scope}: "${unknown.join('", "')}" is not supported by the workflow parser; teach it or the drift guard stays blind to it`,
    );
  }
}

const stringifyRecord = (record: Record<string, unknown> | undefined): Record<string, string> =>
  Object.fromEntries(Object.entries(record ?? {}).map(([key, value]) => [key, String(value)]));

function runDefaults(scope: string, raw: RawDefaults | undefined): RunDefaults {
  allowKeys(`${scope} defaults`, raw, DEFAULTS_KEYS);
  allowKeys(`${scope} defaults.run`, raw?.run, DEFAULTS_RUN_KEYS);
  return {
    ...(raw?.run?.shell === undefined ? {} : { shell: raw.run.shell }),
    ...(raw?.run?.['working-directory'] === undefined
      ? {}
      : { workingDirectory: raw.run['working-directory'] }),
  };
}

function jobContainer(id: string, raw: RawJob['container']): JobContainer | undefined {
  if (raw === undefined) return undefined;
  if (typeof raw === 'string') return { image: raw };
  allowKeys(`job ${id} container`, raw, CONTAINER_KEYS);
  if (typeof raw.image !== 'string' || raw.image.length === 0) {
    throw new UnsupportedWorkflowError(`job ${id} container: "image" must be a string`);
  }
  return {
    image: raw.image,
    ...(raw.options === undefined ? {} : { options: String(raw.options) }),
  };
}

function jobServices(id: string, raw: RawJob['services']): Record<string, JobService> {
  const services: Record<string, JobService> = {};
  for (const [name, service] of Object.entries(raw ?? {})) {
    const scope = `job ${id} service ${name}`;
    allowKeys(scope, service, SERVICE_KEYS);
    if (typeof service?.image !== 'string' || service.image.length === 0) {
      throw new UnsupportedWorkflowError(`${scope}: "image" must be a string`);
    }
    if (service.ports !== undefined && !Array.isArray(service.ports)) {
      throw new UnsupportedWorkflowError(`${scope}: "ports" must be a list`);
    }
    services[name] = {
      image: service.image,
      ports: (service.ports ?? []).map(String),
      ...(service.options === undefined ? {} : { options: String(service.options) }),
    };
  }
  return services;
}

function continueOnError(scope: string, value: unknown): boolean {
  if (value === undefined || value === false) return false;
  if (value === true) return true;
  throw new UnsupportedWorkflowError(`${scope}: continue-on-error must be a literal true or false`);
}

interface MatrixShape {
  projects: string[];
  shards: Record<string, string[]>;
}

function matrixShape(id: string, matrix: Record<string, unknown> | undefined): MatrixShape {
  if (matrix === undefined) return { projects: [], shards: {} };
  const axes = Object.keys(matrix).filter((key) => key !== MATRIX_INCLUDE);
  const axis = axes[0] ?? MATRIX_AXIS;
  const listed = matrix[axis];
  const include = matrix[MATRIX_INCLUDE] ?? [];
  const shardsOnly = axis === MATRIX_SHARD && !(MATRIX_INCLUDE in matrix);
  if (axes.length !== 1 || (axis !== MATRIX_AXIS && !shardsOnly) || !Array.isArray(listed)) {
    throw new UnsupportedWorkflowError(
      `job ${id}: only a matrix with a single "${MATRIX_AXIS}" list and optional "${MATRIX_INCLUDE}" entries, or a single "${MATRIX_SHARD}" list alone, is supported (found ${Object.keys(matrix).join(', ')})`,
    );
  }
  if (shardsOnly) return { projects: [], shards: {} };
  if (!Array.isArray(include)) {
    throw new UnsupportedWorkflowError(`job ${id}: matrix "${MATRIX_INCLUDE}" must be a list`);
  }
  return withIncludedShards(id, listed.map(String), include as Record<string, unknown>[]);
}

function withIncludedShards(
  id: string,
  projects: string[],
  include: readonly Record<string, unknown>[],
): MatrixShape {
  const shards: Record<string, string[]> = {};
  for (const entry of include) {
    const unknown = Object.keys(entry ?? {}).filter((key) => !MATRIX_INCLUDE_KEYS.includes(key));
    const project = entry?.[MATRIX_AXIS];
    const shard = entry?.[MATRIX_SHARD];
    if (unknown.length > 0 || typeof project !== 'string' || typeof shard !== 'string') {
      throw new UnsupportedWorkflowError(
        `job ${id}: a matrix include entry takes a string "${MATRIX_AXIS}" and a string "${MATRIX_SHARD}" (found ${Object.keys(entry ?? {}).join(', ')})`,
      );
    }
    if (projects.includes(project)) {
      throw new UnsupportedWorkflowError(
        `job ${id}: matrix include entry for "${project}" would merge into the listed project, not add a shard job`,
      );
    }
    shards[project] = [...(shards[project] ?? []), shard];
  }
  return { projects: [...projects, ...Object.keys(shards)], shards };
}

function topologicalOrder(jobs: Record<string, WorkflowJob>): string[] {
  const levels = new Map<string, number>();
  const levelOf = (id: string, trail: string[]): number => {
    const known = levels.get(id);
    if (known !== undefined) return known;
    if (trail.includes(id)) throw new UnsupportedWorkflowError(`job ${id} needs itself`);
    const needs = (jobs[id]?.needs ?? []).filter((need) => need in jobs);
    const level =
      needs.length === 0 ? 0 : 1 + Math.max(...needs.map((need) => levelOf(need, [...trail, id])));
    levels.set(id, level);
    return level;
  };
  const ids = Object.keys(jobs);
  return ids
    .map((id, index) => ({ id, index, level: levelOf(id, []) }))
    .sort((a, b) => a.level - b.level || a.index - b.index)
    .map((entry) => entry.id);
}

const LOCAL_ACTION_PREFIX = './';
const COMPOSITE = 'composite';
const CALLER_STEP_KEYS = ['id', 'name', 'uses', 'with', 'continue-on-error', 'timeout-minutes'];
const INPUT_CONDITION = /^inputs\.([\w-]+)\s*==\s*'([^']*)'$/;

const readLocalAction: ActionLoader = (path) =>
  readFileSync(join(process.cwd(), path, 'action.yml'), 'utf8');

function toStep(scope: string, step: RawStep): WorkflowStep {
  allowKeys(scope, step, STEP_KEYS);
  return {
    ...(step.id === undefined ? {} : { id: step.id }),
    ...(step.name === undefined ? {} : { name: step.name }),
    ...(step.if === undefined ? {} : { if: String(step.if) }),
    ...(step.uses === undefined ? {} : { uses: step.uses }),
    ...(step.run === undefined ? {} : { run: step.run }),
    ...(step.shell === undefined ? {} : { shell: step.shell }),
    ...(step['working-directory'] === undefined
      ? {}
      : { workingDirectory: step['working-directory'] }),
    continueOnError: continueOnError(scope, step['continue-on-error']),
    env: stringifyRecord(step.env),
  };
}

function expandLocalAction(scope: string, caller: RawStep, load: ActionLoader): WorkflowStep[] {
  const path = (caller.uses ?? '').slice(LOCAL_ACTION_PREFIX.length);
  allowKeys(scope, caller, CALLER_STEP_KEYS);
  const action = parse(load(path)) as RawAction;
  if (action.runs?.using !== COMPOSITE) {
    throw new UnsupportedWorkflowError(`${scope}: ${caller.uses} is not a composite action`);
  }
  const defaults = Object.fromEntries(
    Object.entries(action.inputs ?? {}).map(([name, input]) => [name, input.default ?? '']),
  );
  const inputs = { ...stringifyRecord(defaults), ...stringifyRecord(caller.with) };
  const expanded = (action.runs.steps ?? []).flatMap((step, index) => {
    const stepScope = `${scope} action ${caller.uses} step ${step.name ?? index + 1}`;
    if (step.if === undefined) return [toStep(stepScope, step)];
    const condition = INPUT_CONDITION.exec(String(step.if));
    const name = condition?.[1] ?? '';
    if (condition === null || !(name in inputs)) {
      throw new UnsupportedWorkflowError(
        `${stepScope}: only an "inputs.<name> == '<value>'" condition on a declared input is supported`,
      );
    }
    if (inputs[name] !== condition[2]) return [];
    const { if: _resolved, ...unconditional } = step;
    return [toStep(stepScope, unconditional)];
  });
  return continueOnError(scope, caller['continue-on-error'])
    ? expanded.map((step) => ({ ...step, continueOnError: true }))
    : expanded;
}

export function parseWorkflow(text: string, loadAction: ActionLoader = readLocalAction): Workflow {
  const document = parse(text) as {
    jobs?: Record<string, RawJob>;
    env?: Record<string, unknown>;
    defaults?: RawDefaults;
  };
  allowKeys('workflow', document, WORKFLOW_KEYS);
  const jobs: Record<string, WorkflowJob> = {};
  for (const [id, raw] of Object.entries(document.jobs ?? {})) {
    allowKeys(`job ${id}`, raw, JOB_KEYS);
    allowKeys(`job ${id} strategy`, raw.strategy, STRATEGY_KEYS);
    const matrix = matrixShape(id, raw.strategy?.matrix);
    const container = jobContainer(id, raw.container);
    jobs[id] = {
      id,
      ...(container === undefined ? {} : { container }),
      services: jobServices(id, raw.services),
      needs: raw.needs === undefined ? [] : [raw.needs].flat(),
      ...(raw.if === undefined ? {} : { if: String(raw.if) }),
      matrixProjects: matrix.projects,
      matrixShards: matrix.shards,
      defaults: runDefaults(`job ${id}`, raw.defaults),
      env: stringifyRecord(raw.env),
      outputs: stringifyRecord(raw.outputs),
      steps: (raw.steps ?? []).flatMap((step, index) => {
        const scope = `job ${id} step ${step.name ?? index + 1}`;
        return step.uses?.startsWith(LOCAL_ACTION_PREFIX)
          ? expandLocalAction(scope, step, loadAction)
          : [toStep(scope, step)];
      }),
    };
  }
  return {
    jobs,
    order: topologicalOrder(jobs),
    env: stringifyRecord(document.env),
    defaults: runDefaults('workflow', document.defaults),
  };
}
