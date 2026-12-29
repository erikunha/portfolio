import { existsSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { resolveSpecifier } from '../lib/import-closure.ts';
import { importedSpecifiers } from '../lib/imported-specifiers.ts';
import { isMain } from '../lib/is-main.ts';
import { listFiles } from '../lib/walk.ts';

export type BoundaryRule =
  'kernel-up' | 'components-up' | 'features-up' | 'cross-feature' | 'server-react' | 'ai-seam';

export interface BoundaryEdge {
  readonly rule: BoundaryRule;
  readonly from: string;
  readonly to: string;
}

export const BOUNDARY_RULES: readonly BoundaryRule[] = [
  'kernel-up',
  'components-up',
  'features-up',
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
const SOURCE = /\.(?:ts|tsx|mts|cts|js|jsx|mjs|cjs)$/;
const NOT_SHIPPED = /\.(?:test|spec|e2e)\.[cm]?[jt]sx?$|\.d\.[cm]?ts$/;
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

function packageRulesBroken(file: string, specifier: string): BoundaryRule[] {
  const broken: BoundaryRule[] = [];
  if (REACT_PACKAGES.test(specifier) && inPureSegment(file)) broken.push('server-react');
  if (AI_PACKAGES.test(specifier) && !file.startsWith(AI_SEAM)) broken.push('ai-seam');
  return broken;
}

function layerRulesBroken(file: string, target: string): BoundaryRule[] {
  const broken: BoundaryRule[] = [];
  const layer = top(file);
  const targetLayer = top(target);
  if (KERNEL.has(layer) && ABOVE_KERNEL.has(targetLayer)) broken.push('kernel-up');
  if (layer === 'components' && ABOVE_COMPONENTS.has(targetLayer)) broken.push('components-up');
  if (layer === FEATURES && targetLayer === 'app') broken.push('features-up');
  const own = featureOf(file);
  const other = featureOf(target);
  if (own !== undefined && other !== undefined && own !== other) broken.push('cross-feature');
  return broken;
}

export function edgesOf(file: string, specifiers: readonly string[], root: string): BoundaryEdge[] {
  return specifiers.flatMap((specifier) => {
    const packageEdges = packageRulesBroken(file, specifier).map((rule) => ({
      rule,
      from: file,
      to: specifier,
    }));
    const target = resolveSpecifier(specifier, file, root);
    if (target === null) return packageEdges;
    const layerEdges = layerRulesBroken(file, target).map((rule) => ({
      rule,
      from: file,
      to: target,
    }));
    return [...packageEdges, ...layerEdges];
  });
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
        return edgesOf(file, importedSpecifiers(file, text), root);
      });
  });
}

export const BOUNDARY_PREFIX = 'boundaries/';

const edgesByRule = (edges: readonly BoundaryEdge[]) => Map.groupBy(edges, (edge) => edge.rule);

export function boundaryCounts(edges: readonly BoundaryEdge[]): Record<string, number> {
  const byRule = edgesByRule(edges);
  return Object.fromEntries(
    BOUNDARY_RULES.map((rule) => [`${BOUNDARY_PREFIX}${rule}`, byRule.get(rule)?.length ?? 0]),
  );
}

export function renderEdges(edges: readonly BoundaryEdge[]): string {
  const byRule = edgesByRule(edges);
  const lines = BOUNDARY_RULES.flatMap((rule) => {
    const hits = byRule.get(rule) ?? [];
    return [`${rule}: ${hits.length}`, ...hits.map((edge) => `  ${edge.from} -> ${edge.to}`)];
  });
  return [...lines, `total: ${edges.length}`].join('\n');
}

if (isMain(import.meta.url)) {
  process.stdout.write(`${renderEdges(boundaryEdges(process.cwd()))}\n`);
}
