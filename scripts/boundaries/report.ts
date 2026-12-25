import { existsSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import ts from '@typescript/typescript6';
import { resolveSpecifier } from '../lib/import-closure.ts';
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

const NAMESPACE_EXPORT = /\bexport\s+(?:type\s+)?\*\s*as\b/;

const shipped = (file: string): boolean => SOURCE.test(file) && !NOT_SHIPPED.test(file);

export function importedSpecifiers(file: string, text: string): string[] {
  const listed = ts.preProcessFile(text, true, true).importedFiles.map((entry) => entry.fileName);
  if (!NAMESPACE_EXPORT.test(text)) return listed;
  const { statements } = ts.createSourceFile(file, text, ts.ScriptTarget.Latest);
  const namespaces = statements.flatMap((statement) =>
    ts.isExportDeclaration(statement) &&
    statement.exportClause !== undefined &&
    ts.isNamespaceExport(statement.exportClause) &&
    statement.moduleSpecifier !== undefined &&
    ts.isStringLiteral(statement.moduleSpecifier)
      ? [statement.moduleSpecifier.text]
      : [],
  );
  return [...new Set([...listed, ...namespaces])];
}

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
