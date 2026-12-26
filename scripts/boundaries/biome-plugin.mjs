import { ast, defineRule, registerDiagnostic } from '@biomejs/runtime/plugin';

const PLUGIN_PATH = '/scripts/boundaries/biome-plugin.mjs';
const SOURCE = /\.(?:ts|tsx|mts|cts|js|jsx|mjs|cjs)$/;
const NOT_SHIPPED =
  /(?:^|\/)(?:node_modules|__tests__|testing)\/|\.(?:test|spec|e2e)\.[cm]?[jt]sx?$|\.d\.[cm]?ts$/;
const SHIPPED = /^(?:app|components|content|design-system|features|lib)\//;
const KERNEL = ['lib', 'content', 'design-system'];
const ABOVE_KERNEL = ['components', 'features', 'app'];
const ABOVE_COMPONENTS = ['features', 'app'];
const AI_SEAM = 'features/ask/server/';
const PURE_SEGMENTS = ['server', 'model', 'wire'];
const REACT_PACKAGES = /^react(?:-dom)?(?:\/|$)/;
const AI_PACKAGES = /^(?:ai|@ai-sdk\/[^/]+)(?:\/|$)/;
const LOADERS = /^(?:require|vi\.(?:mock|doMock|unmock|doUnmock|importActual|importMock))$/;
const RELATIVE = /^\.{1,2}(?:\/|$)/;
const REDUNDANT_SEGMENTS = ['', '.', '..'];
const WRAPPERS = [
  'JS_PARENTHESIZED_EXPRESSION',
  'TS_AS_EXPRESSION',
  'TS_SATISFIES_EXPRESSION',
  'TS_NON_NULL_ASSERTION_EXPRESSION',
  'TS_TYPE_ASSERTION_EXPRESSION',
  'TS_INSTANTIATION_EXPRESSION',
];

const frame = String(new Error('root').stack)
  .split('\n')
  .find((line) => line.includes(PLUGIN_PATH));
if (frame === undefined) {
  throw new Error('boundaries: cannot find the project root, so no import can be checked');
}
const root = frame.slice(frame.indexOf('/'), frame.indexOf(PLUGIN_PATH) + 1);

function join(dir, specifier) {
  const parts = dir.split('/').slice(0, -1);
  for (const part of specifier.split('/')) {
    if (part === '..') {
      if (parts.length === 0) return undefined;
      parts.pop();
    } else if (part !== '.' && part !== '') parts.push(part);
  }
  return parts.join('/');
}

function targetOf(specifier, file) {
  let named;
  if (specifier.startsWith('@/')) named = join(root, `./${specifier.slice(2)}`);
  else if (RELATIVE.test(specifier)) named = join(`${root}${file}`, specifier);
  return named?.startsWith(root) ? named.slice(root.length) : undefined;
}

function afterClimb(specifier) {
  if (specifier.startsWith('@/')) return specifier.slice(2).split('/');
  if (!RELATIVE.test(specifier)) return [];
  const parts = specifier.replace(/\/$/, '').split('/');
  if (parts[0] === '.') return parts.slice(1);
  const down = parts.findIndex((part) => part !== '..');
  return down === -1 ? [] : parts.slice(down);
}

function misspelled(specifier) {
  return afterClimb(specifier).some((part) => REDUNDANT_SEGMENTS.includes(part));
}

function unwrapped(node) {
  return WRAPPERS.includes(node?.kind) ? unwrapped(node.expression) : node;
}

function brokenBy(file, specifier) {
  const broken = [];
  const [layer, name] = file.split('/');
  if (REACT_PACKAGES.test(specifier)) {
    if (
      file
        .split('/')
        .slice(0, -1)
        .some((segment) => PURE_SEGMENTS.includes(segment))
    ) {
      broken.push('server-react');
    }
  }
  if (AI_PACKAGES.test(specifier) && !file.startsWith(AI_SEAM)) broken.push('ai-seam');
  const target = targetOf(specifier, file);
  if (target === undefined) return broken;
  const [targetLayer, targetName] = target.split('/');
  if (KERNEL.includes(layer) && ABOVE_KERNEL.includes(targetLayer)) broken.push('kernel-up');
  if (layer === 'components' && ABOVE_COMPONENTS.includes(targetLayer)) {
    broken.push('components-up');
  }
  if (layer === 'features' && targetLayer === 'app') broken.push('features-up');
  if (
    layer === 'features' &&
    targetLayer === 'features' &&
    targetName !== undefined &&
    name !== targetName
  ) {
    broken.push('cross-feature');
  }
  return broken;
}

function unquote(node) {
  const text = node?.text?.trim();
  return /^(['"`])(?:(?!\1|\$\{)[^\\])*\1$/.test(text ?? '') ? text.slice(1, -1) : undefined;
}

function specifierNode(node) {
  if (node.kind === 'JS_MODULE_SOURCE') return node;
  if (node.kind === 'TS_IMPORT_TYPE') return node.arguments?.argument;
  if (node.kind === 'JS_CALL_EXPRESSION' && !LOADERS.test(unwrapped(node.callee)?.text ?? ''))
    return undefined;
  return unwrapped(node.arguments?.args?.[0]);
}

export const importBoundaries = defineRule({
  query: ast(
    'JS_MODULE_SOURCE',
    'JS_IMPORT_CALL_EXPRESSION',
    'JS_CALL_EXPRESSION',
    'TS_IMPORT_TYPE',
  ),
  run(node, ctx) {
    const found = specifierNode(node);
    const specifier = unquote(found);
    if (specifier === undefined) return;
    if (!ctx.filePath.startsWith(root)) {
      registerDiagnostic(
        found,
        'error',
        `boundaries/outside-root: ${ctx.filePath} is outside ${root}, so ${specifier} was not checked`,
      );
      return;
    }
    const file = ctx.filePath.slice(root.length);
    if (misspelled(specifier)) {
      registerDiagnostic(
        found,
        'error',
        `boundaries/path-spelling: ${file} must write ${specifier} without empty, . or .. segments after its first climb`,
      );
    }
    if (!SHIPPED.test(file) || !SOURCE.test(file) || NOT_SHIPPED.test(file)) return;
    for (const rule of brokenBy(file, specifier)) {
      registerDiagnostic(
        found,
        'error',
        `boundaries/${rule}: ${file} must not import ${specifier}`,
      );
    }
  },
});
