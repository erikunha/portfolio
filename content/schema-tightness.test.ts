import { readdirSync } from 'node:fs';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { describe, expect, it } from 'vitest';
import { z } from 'zod';
import { AboutContentSchema, MeasuredSchema } from './schemas';

const CONTENT_DIR = fileURLToPath(new URL('.', import.meta.url));
const MODULE_PATTERN = /(?<!\.test)\.ts$/;
const MIN_EXPECTED_SCHEMAS = 40;

const EMPTY_IS_MEANT = new Set(['AboutContentSchema.code.tokens[].className']);

const LEAF_TYPES = new Set(['boolean', 'enum', 'literal', 'number']);

type Node = z.core.$ZodTypes;

function childrenOf(node: Node, path: string): [Node, string][] {
  const def = node._zod.def;
  switch (def.type) {
    case 'object':
      return Object.entries(def.shape).map(([key, child]) => [child as Node, `${path}.${key}`]);
    case 'array':
      return [[def.element as Node, `${path}[]`]];
    case 'tuple':
      return def.items.map((item, index) => [item as Node, `${path}[${index}]`]);
    case 'union':
      return def.options.map((option) => [option as Node, path]);
    case 'record':
      return [[def.valueType as Node, `${path}{}`]];
    case 'default':
    case 'nullable':
    case 'optional':
    case 'readonly':
      return [[def.innerType as Node, path]];
    default:
      throw new Error(`${path}: the walk does not know the schema type "${def.type}"`);
  }
}

function emptyStringFields(node: Node, path: string): string[] {
  const { type } = node._zod.def;
  if (type === 'string') return z.safeParse(node, '').success ? [path] : [];
  if (LEAF_TYPES.has(type)) return [];
  return childrenOf(node, path).flatMap(([child, childPath]) =>
    emptyStringFields(child, childPath),
  );
}

async function exportedSchemas(): Promise<[string, Node][]> {
  const files = readdirSync(CONTENT_DIR).filter((name) => MODULE_PATTERN.test(name));
  const found = new Map<unknown, string>();
  for (const file of files) {
    const moduleExports: Record<string, unknown> = await import(
      pathToFileURL(`${CONTENT_DIR}${file}`).href
    );
    for (const [name, value] of Object.entries(moduleExports)) {
      if (value instanceof z.ZodType && !found.has(value)) found.set(value, name);
    }
  }
  return [...found].map(([schema, name]) => [name, schema as Node]);
}

describe('content schemas refuse an empty string', () => {
  it('in every field of every exported schema, except where empty is meant', async () => {
    const schemas = await exportedSchemas();
    expect(schemas.length).toBeGreaterThanOrEqual(MIN_EXPECTED_SCHEMAS);

    const open = schemas.flatMap(([name, schema]) => emptyStringFields(schema, name));

    expect([...new Set(open)].filter((path) => !EMPTY_IS_MEANT.has(path))).toEqual([]);
  });

  it('refuses an empty code token text', () => {
    const token = AboutContentSchema.shape.code.shape.tokens.element;

    expect(token.safeParse({ id: 0, text: '', className: '' }).success).toBe(false);
    expect(token.safeParse({ id: 0, text: '\n', className: '' }).success).toBe(true);
  });

  it('refuses an empty tile description, except for the latency tile', () => {
    const metric = MeasuredSchema.shape.ask.shape.metrics.element;
    const tile = { label: 'EVAL PASS-RATE', description: '' };

    expect(metric.safeParse({ ...tile, key: 'evalPassRate' }).success).toBe(false);
    expect(metric.safeParse({ ...tile, key: 'p95LatencyMs' }).success).toBe(true);
  });
});
