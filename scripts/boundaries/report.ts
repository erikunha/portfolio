import { existsSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import ts from 'typescript';
import { resolveSpecifier } from '../lib/import-closure.ts';
import { isMain } from '../lib/is-main.ts';
import { listFiles } from '../lib/walk.ts';

export type BoundaryRule =
  | 'kernel-up'
  | 'components-up'
  | 'cross-feature'
  | 'server-react'
  | 'ai-seam';

export interface BoundaryEdge {
  readonly rule: BoundaryRule;
  readonly from: string;
  readonly to: string;
}

export const BOUNDARY_RULES: readonly BoundaryRule[] = [
  'kernel-up',
  'components-up',
  'cross-feature',
  'server-react',
  'ai-seam',
];

const SHIPPED_ROOTS = ['app', 'components', 'content', 'design-system', 'features', 'lib'];
const KERNEL = new Set(['lib', 'content', 'design-system']);
const ABOVE_KERNEL = new Set(['components', 'features', 'app']);
const ABOVE_COMPONENTS = new Set(['features', 'app']);
const FEATURES = 'features';
const AI_SEAM = 'features/ask/server/';
const PURE_SEGMENTS = new Set(['server', 'model', 'wire']);
const REACT_PACKAGES = /^react(?:-dom)?(?:\/|$)/;
const AI_PACKAGES = /^(?:ai|@ai-sdk\/[^/]+)(?:\/|$)/;
const SOURCE = /\.(?:ts|tsx|mts|cts)$/;
const NOT_SHIPPED = /\.(?:test|spec|e2e)\.[cm]?tsx?$|\.d\.ts$/;
const SKIP_DIRS: ReadonlySet<string> = new Set(['node_modules', '__tests__', 'testing']);
const PATH_SEPARATOR = '/';

const top = (file: string): string => file.split(PATH_SEPARATOR)[0] ?? '';

const featureOf = (file: string): string | undefined => {
  const [root, name] = file.split(PATH_SEPARATOR);
  return root === FEATURES ? name : undefined;
};

const inPureSegment = (file: string): boolean =>
  file
    .split(PATH_SEPARATOR)
    .slice(0, -1)
    .some((segment) => PURE_SEGMENTS.has(segment));

export function edgesOf(file: string, specifiers: readonly string[], root: string): BoundaryEdge[] {
  const edges: BoundaryEdge[] = [];
  const layer = top(file);
  for (const specifier of specifiers) {
    if (REACT_PACKAGES.test(specifier) && inPureSegment(file)) {
      edges.push({ rule: 'server-react', from: file, to: specifier });
    }
    if (AI_PACKAGES.test(specifier) && !file.startsWith(AI_SEAM)) {
      edges.push({ rule: 'ai-seam', from: file, to: specifier });
    }
    const target = resolveSpecifier(specifier, file, root);
    if (target === null) continue;
    const targetLayer = top(target);
    if (KERNEL.has(layer) && ABOVE_KERNEL.has(targetLayer)) {
      edges.push({ rule: 'kernel-up', from: file, to: target });
    }
    if (layer === 'components' && ABOVE_COMPONENTS.has(targetLayer)) {
      edges.push({ rule: 'components-up', from: file, to: target });
    }
    const own = featureOf(file);
    const other = featureOf(target);
    if (own !== undefined && other !== undefined && own !== other) {
      edges.push({ rule: 'cross-feature', from: file, to: target });
    }
  }
  return edges;
}

const shipped = (file: string): boolean => SOURCE.test(file) && !NOT_SHIPPED.test(file);

export function boundaryEdges(root: string): BoundaryEdge[] {
  return SHIPPED_ROOTS.flatMap((dir) => {
    if (!existsSync(join(root, dir))) return [];
    return listFiles(join(root, dir), { include: SOURCE, skipDirs: SKIP_DIRS })
      .map((file) => `${dir}${PATH_SEPARATOR}${file}`)
      .filter(shipped)
      .flatMap((file) => {
        const text = readFileSync(join(root, file), 'utf8');
        const specifiers = ts
          .preProcessFile(text, true, true)
          .importedFiles.map((entry) => entry.fileName);
        return edgesOf(file, specifiers, root);
      });
  });
}

export const BOUNDARY_PREFIX = 'boundaries/';

export function boundaryCounts(edges: readonly BoundaryEdge[]): Record<string, number> {
  return Object.fromEntries(
    BOUNDARY_RULES.map((rule) => [
      `${BOUNDARY_PREFIX}${rule}`,
      edges.filter((edge) => edge.rule === rule).length,
    ]),
  );
}

export function renderEdges(edges: readonly BoundaryEdge[]): string {
  const lines = BOUNDARY_RULES.flatMap((rule) => {
    const hits = edges.filter((edge) => edge.rule === rule);
    return [`${rule}: ${hits.length}`, ...hits.map((edge) => `  ${edge.from} -> ${edge.to}`)];
  });
  return [...lines, `total: ${edges.length}`].join('\n');
}

if (isMain(import.meta.url)) {
  process.stdout.write(`${renderEdges(boundaryEdges(process.cwd()))}\n`);
}
