import { createHash } from 'node:crypto';
import { createRequire } from 'node:module';
import { resolve } from 'node:path';
import type TypeScript from '@typescript/typescript6';
import { type LineRange, SOURCE_LINE_BREAK, withinLines } from './check-mutation-changed.ts';

export type { LineRange };

export interface PlannedPart extends LineRange {
  file: string;
  mutants: number;
}

export interface SourceRecord {
  digest: string;
  lines: number;
}

export interface InstrumentedMutant {
  mutatorName: string;
  replacement: string;
  location: { start: { line: number; column: number }; end: { line: number; column: number } };
}

interface InstrumenterModule {
  Instrumenter: new (
    logger: Record<string, () => unknown>,
  ) => {
    instrument(
      files: { name: string; mutate: true | object[]; content: string }[],
      options: { ignorers: never[]; plugins: null; excludedMutations: string[] },
    ): Promise<{ mutants: InstrumentedMutant[] }>;
  };
}

export const MUTANTS_PER_PART = 180;

const LOAD_TIME_MUTANTS_ALONE = 40;

interface Segment extends LineRange {
  atLoad: boolean;
}

const TYPESCRIPT_MODULE = '@typescript/typescript6';

const INSTRUMENTER = new URL(
  '../instrumenter/dist/src/index.js',
  import.meta.resolve('@stryker-mutator/core/package.json'),
);
const REACHING_DIRECTIVE = /Stryker\s+(?:disable|restore)/;
const FIRST_LINE = 1;

const silent = () => undefined;
const SILENT_LOGGER = {
  isDebugEnabled: () => false,
  trace: silent,
  debug: silent,
  info: silent,
  warn: silent,
  error: silent,
};

export function sourceRecord(content: string): SourceRecord {
  return {
    digest: createHash('sha256').update(content).digest('hex'),
    lines: content.split(SOURCE_LINE_BREAK).length,
  };
}

export async function instrumentedMutants(
  file: string,
  content: string,
  mutate: true | object[],
): Promise<InstrumentedMutant[]> {
  const { Instrumenter } = (await import(INSTRUMENTER.href)) as InstrumenterModule;
  const { mutants } = await new Instrumenter(SILENT_LOGGER).instrument(
    [{ name: resolve(file), mutate, content }],
    { ignorers: [], plugins: null, excludedMutations: [] },
  );
  return mutants;
}

function statementSegments(file: string, content: string): Segment[] {
  const ts = createRequire(import.meta.url)(TYPESCRIPT_MODULE) as typeof TypeScript;
  const source = ts.createSourceFile(file, content, ts.ScriptTarget.Latest, false);
  const lineOf = (position: number) =>
    source.getLineAndCharacterOfPosition(position).line + FIRST_LINE;
  const holdsFunction = (node: TypeScript.Node): boolean =>
    ts.isFunctionLike(node) ||
    ts.isClassLike(node) ||
    ts.forEachChild(node, (child) => holdsFunction(child) || undefined) === true;
  const starts = [FIRST_LINE];
  const running = new Set<number>();
  let reached = 0;
  for (const statement of source.statements) {
    const first = lineOf(statement.getStart(source));
    if (reached > 0 && first > reached) starts.push(first);
    reached = Math.max(reached, lineOf(statement.getEnd()));
    if (holdsFunction(statement)) running.add(starts.length - 1);
  }
  const { lines } = sourceRecord(content);
  return starts.map((start, index) => ({
    start,
    end: (starts[index + 1] ?? lines + 1) - 1,
    atLoad: !running.has(index),
  }));
}

function packedStarts(weights: readonly number[], capacity: number): number[] {
  const starts = [0];
  let held = 0;
  for (const [index, weight] of weights.entries()) {
    if (weight > 0 && held > 0 && held + weight > capacity) {
      starts.push(index);
      held = 0;
    }
    held += weight;
  }
  return starts;
}

function balancedStarts(weights: readonly number[], limit: number): number[] {
  const fewest = packedStarts(weights, limit).length;
  let low = 1;
  let high = limit;
  while (low < high) {
    const middle = Math.floor((low + high) / 2);
    if (packedStarts(weights, middle).length > fewest) low = middle + 1;
    else high = middle;
  }
  return packedStarts(weights, low);
}

function total(weights: readonly number[]): number {
  return weights.reduce((sum, weight) => sum + weight, 0);
}

function loadedApart(segments: readonly Segment[], weights: readonly number[]): boolean[] {
  const apart = segments.map(() => false);
  let from = 0;
  for (let index = 0; index <= segments.length; index += 1) {
    if (segments[index]?.atLoad || weights[index] === 0) continue;
    if (total(weights.slice(from, index)) >= LOAD_TIME_MUTANTS_ALONE) {
      apart.fill(true, from, index);
    }
    from = index + 1;
  }
  return apart;
}

function partStarts(weights: readonly number[], apart: readonly boolean[], limit: number) {
  const bounds = apart.flatMap((kind, index) => (kind === apart[index - 1] ? [] : [index]));
  return bounds.flatMap((from, bound) =>
    balancedStarts(weights.slice(from, bounds[bound + 1]), limit).map((start) => from + start),
  );
}

function holds(range: LineRange, { location: { start, end } }: InstrumentedMutant): boolean {
  const reported = {
    start: { line: start.line + FIRST_LINE },
    end: { line: end.line + FIRST_LINE },
  };
  return withinLines({ location: reported }, range);
}

export function coversWholeFile({ start, end }: LineRange, lines: number): boolean {
  return start === FIRST_LINE && end === lines;
}

export function partLabel(file: string, range: LineRange, lines: number): string {
  return coversWholeFile(range, lines) ? file : `${file} lines ${range.start}-${range.end}`;
}

async function measuredSegments(file: string, content: string) {
  const mutants = await instrumentedMutants(file, content, true);
  const segments = statementSegments(file, content);
  const weights = segments.map((segment) => mutants.filter((m) => holds(segment, m)).length);
  return { mutants, segments, weights };
}

export async function runsOnlyAtLoad(
  file: string,
  content: string,
  range: LineRange,
): Promise<boolean> {
  if (REACHING_DIRECTIVE.test(content)) return false;
  const { segments, weights } = await measuredSegments(file, content);
  const within = segments.flatMap((segment, index) =>
    segment.start >= range.start && segment.end <= range.end && weights[index] ? [index] : [],
  );
  return (
    within.every((index) => segments[index]?.atLoad) &&
    total(within.map((index) => weights[index] ?? 0)) >= LOAD_TIME_MUTANTS_ALONE
  );
}

export async function splitSource(
  file: string,
  content: string,
  limit: number = MUTANTS_PER_PART,
): Promise<{ source: SourceRecord; parts: PlannedPart[] }> {
  const source = sourceRecord(content);
  const { mutants, segments, weights } = await measuredSegments(file, content);
  const whole = { file, start: FIRST_LINE, end: source.lines, mutants: mutants.length };
  if (REACHING_DIRECTIVE.test(content) || total(weights) !== mutants.length) {
    return { source, parts: [whole] };
  }
  const apart = loadedApart(segments, weights);
  const starts = partStarts(weights, apart, limit);
  if (starts.length === 1) return { source, parts: [whole] };
  const parts = starts.map((from, index) => {
    const next = starts[index + 1] ?? segments.length;
    return {
      file,
      start: segments[from]?.start ?? FIRST_LINE,
      end: segments[next - 1]?.end ?? source.lines,
      mutants: total(weights.slice(from, next)),
    };
  });
  return { source, parts };
}
