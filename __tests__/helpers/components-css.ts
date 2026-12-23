import { existsSync, readFileSync } from 'node:fs';
import path from 'node:path';
import { findUnimportedStylesheets } from '@/__tests__/helpers/unimported-stylesheets';
import { importsOf, STYLESHEET_ENTRIES } from '@/scripts/lib/css-files';

const ROOT = path.resolve(__dirname, '../..');
const CSS_DIR = path.join(ROOT, 'app/css');
const GLOBALS_CSS = path.join(ROOT, 'app/globals.css');
const BASE_CSS = 'base.css';

const NOT_COMPONENTS = new Set([
  'app/css/theme.css',
  'app/css/base.css',
  'features/motion/ui/CRTOverlay/CRTOverlay.css',
  'app/css/animations.css',
  'app/css/print.css',
  'app/css/forced-colors.css',
]);
const DESIGN_SYSTEM_PREFIX = 'design-system/';

export function componentsCssFiles(root: string = ROOT): string[] {
  const imported = STYLESHEET_ENTRIES.filter((entry) => existsSync(path.join(root, entry)))
    .flatMap((entry) => importsOf(root, entry))
    .filter((file) => !NOT_COMPONENTS.has(file) && !file.startsWith(DESIGN_SYSTEM_PREFIX));
  const unimported = findUnimportedStylesheets(root);
  if (unimported.length > 0) {
    throw new Error(
      `none of ${STYLESHEET_ENTRIES.join(', ')} imports these stylesheets: ${unimported.join(', ')}. ` +
        'An unimported stylesheet is never shipped, so a stylesheet assertion that reads it ' +
        'would pass against CSS the browser never loads.',
    );
  }
  return imported;
}

export function readComponentsCssRaw(root: string = ROOT): string {
  // behavioral-test-allow: reads the shipped stylesheet partials; jsdom cannot evaluate CSS cascade/media-query resolution
  return componentsCssFiles(root)
    .map((f) => readFileSync(path.join(root, f), 'utf-8'))
    .join('\n');
}

export function readComponentsCss(): string {
  return resolveViewportTokens(readComponentsCssRaw());
}

export function readBaseCssRaw(): string {
  // behavioral-test-allow: reads the shipped stylesheet entrypoint; jsdom cannot evaluate CSS cascade order
  const globals = readFileSync(GLOBALS_CSS, 'utf-8');
  if (!globals.includes(`./css/${BASE_CSS}`)) {
    throw new Error(
      `app/globals.css does not import app/css/${BASE_CSS}. An unimported partial is never shipped, ` +
        'so a stylesheet assertion that reads it would pass against CSS the browser never loads.',
    );
  }
  // behavioral-test-allow: reads the shipped stylesheet partial; jsdom cannot evaluate CSS cascade/media-query resolution
  return readFileSync(path.join(CSS_DIR, BASE_CSS), 'utf-8');
}

export function readBaseCss(): string {
  return resolveViewportTokens(readBaseCssRaw());
}

const THEME_CSS = path.join(CSS_DIR, 'theme.css');
const VIEWPORT_DECLARATION = /(--viewport-[\w-]+):\s*([\d.]+(?:px|rem));/g;
const VIEWPORT_REFERENCE = /theme\((--viewport-[\w-]+)\)/g;
const REM_PX = 16;
const REM_LENGTH = /^([\d.]+)rem$/;

export function readViewportTokens(): Record<string, string> {
  // behavioral-test-allow: reads the shipped token file; jsdom cannot evaluate media-query resolution
  const theme = readFileSync(THEME_CSS, 'utf-8');
  return Object.fromEntries(
    Array.from(theme.matchAll(VIEWPORT_DECLARATION), (m) => [m[1] ?? '', m[2] ?? '']),
  );
}

export function resolveViewportTokens(css: string): string {
  const tokens = readViewportTokens();
  return css.replace(VIEWPORT_REFERENCE, (reference, name: string) => {
    const value = tokens[name];
    if (value === undefined) throw new Error(`${reference} names a viewport token theme.css lacks`);
    const rem = value.match(REM_LENGTH)?.[1];
    return rem === undefined ? value : `${Number.parseFloat(rem) * REM_PX}px`;
  });
}
