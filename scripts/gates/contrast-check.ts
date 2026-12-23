import { readFileSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { parseThemeColors } from '../../app/(en)/design-system/_lib/theme-tokens.ts';
import { isMain } from '../lib/is-main.ts';

type Rgb = [number, number, number];
type Pair = [fg: string, bg: string, minRatio: number, label: string];

const ARGV_OFFSET = 2;
const SHORT_HEX_LENGTH = 3;
const HEX_DIGITS_PER_CHANNEL = 2;
const HEX_RADIX = 16;
const HEX_BODY_LENGTH = 6;
const CHANNEL_MAX = 255;
const SRGB_LINEAR_CUTOFF = 0.04045;
const SRGB_LINEAR_DIVISOR = 12.92;
const SRGB_OFFSET = 0.055;
const SRGB_SCALE = 1.055;
const SRGB_GAMMA = 2.4;
const RED_LUMINANCE_WEIGHT = 0.2126;
const GREEN_LUMINANCE_WEIGHT = 0.7152;
const BLUE_LUMINANCE_WEIGHT = 0.0722;
const LUMINANCE_WEIGHTS = [RED_LUMINANCE_WEIGHT, GREEN_LUMINANCE_WEIGHT, BLUE_LUMINANCE_WEIGHT];
const LUMINANCE_FLARE = 0.05;
const RATIO_DECIMALS = 2;
const FAILURE_EXIT_CODE = 1;
const TEXT_MIN = 4.5;
const NON_TEXT_MIN = 3.0;
const DEFAULT_THEME_PATH = resolve(
  dirname(fileURLToPath(import.meta.url)),
  '../../app/css/theme.css',
);
const RGB_FUNCTION = /rgba?\((\d+),\s*(\d+),\s*(\d+)/;

const PAIRS: Pair[] = [
  ['text', 'carbon-950', TEXT_MIN, 'semantic body text on base'],
  ['text', 'carbon-900', TEXT_MIN, 'semantic body text on shell'],
  ['text-secondary', 'carbon-950', TEXT_MIN, 'semantic secondary text on base'],
  ['text-secondary', 'carbon-900', TEXT_MIN, 'semantic secondary text on shell'],
  ['signal-400', 'carbon-950', TEXT_MIN, 'muted text on base'],
  ['signal-700', 'carbon-950', TEXT_MIN, 'site map links on base'],
  ['signal-700', 'carbon-900', TEXT_MIN, 'site map links on card'],
  ['signal-300', 'carbon-950', TEXT_MIN, 'faint text on base'],
  ['sage-50', 'carbon-950', TEXT_MIN, 'sage-50 foreground title text on base'],
  ['signal-500', 'carbon-950', NON_TEXT_MIN, 'signal on base (large text)'],
  ['sage-50', 'carbon-900', TEXT_MIN, 'body text on shell'],
  ['sage-500', 'carbon-950', TEXT_MIN, 'form placeholder on base'],
  ['signal-500', 'carbon-900', NON_TEXT_MIN, 'signal on shell (large text)'],
  ['sage-400', 'carbon-950', TEXT_MIN, 'sage-400 meta text on base (/links)'],
  ['coral-300', 'carbon-950', TEXT_MIN, 'alert text on base (errors, clip LED)'],
];

const BORDER_PAIRS: Pair[] = [
  ['sage-300', 'surface-raised', NON_TEXT_MIN, 'border sage-300 on surface-raised (non-text)'],
];

const ROLE_PAIRS: Pair[] = [
  ...(
    [
      ['text', 'surface', TEXT_MIN],
      ['text-muted', 'surface', TEXT_MIN],
      ['on-accent', 'accent', TEXT_MIN],
      ['accent', 'surface', NON_TEXT_MIN],
      ['focus', 'surface', NON_TEXT_MIN],
      ['warning', 'surface', TEXT_MIN],
      ['danger', 'surface', TEXT_MIN],
    ] as [string, string, number][]
  ).map(([fg, bg, min]): Pair => [fg, bg, min, `role ${fg} on ${bg}`]),
  ...BORDER_PAIRS,
];

const ROLE_NAMES = [
  'surface',
  'surface-raised',
  'border',
  'border-strong',
  'accent',
  'on-accent',
  'text-muted',
  'focus',
  'warning',
  'danger',
  'scrim',
];

function hexToRgb(hex: string): Rgb {
  const h = hex.replace('#', '').slice(0, HEX_BODY_LENGTH);
  const len = h.length === SHORT_HEX_LENGTH ? 1 : HEX_DIGITS_PER_CHANNEL;
  const channel = (i: number): number =>
    Number.parseInt(
      h.substring(i * len, i * len + len).padEnd(HEX_DIGITS_PER_CHANNEL, h[i * len]),
      HEX_RADIX,
    );
  return [channel(0), channel(1), channel(2)];
}

function parseColor(value: string): Rgb | null {
  if (value.startsWith('#')) return hexToRgb(value);
  const m = value.match(RGB_FUNCTION);
  if (m) return [Number(m[1]), Number(m[2]), Number(m[3])];
  return null;
}

function relativeLuminance(rgb: Rgb): number {
  return rgb.reduce((sum, c, i) => {
    const s = c / CHANNEL_MAX;
    const lin =
      s <= SRGB_LINEAR_CUTOFF
        ? s / SRGB_LINEAR_DIVISOR
        : ((s + SRGB_OFFSET) / SRGB_SCALE) ** SRGB_GAMMA;
    return sum + lin * (LUMINANCE_WEIGHTS[i] ?? 0);
  }, 0);
}

function contrastRatio(c1: Rgb, c2: Rgb): number {
  const l1 = relativeLuminance(c1);
  const l2 = relativeLuminance(c2);
  const [light, dark] = l1 > l2 ? [l1, l2] : [l2, l1];
  return (light + LUMINANCE_FLARE) / (dark + LUMINANCE_FLARE);
}

function errorMessage(err: unknown): string {
  return err instanceof Error ? err.message : String(err);
}

type Theme = ReturnType<typeof parseThemeColors>;

function themeColor(theme: Theme, name: string): Rgb {
  const val = theme[name];
  if (!val) throw new Error(`--color-${name} not found in app/css/theme.css`);
  const rgb = parseColor(val);
  if (!rgb) throw new Error(`Cannot parse --color-${name}: ${val}`);
  return rgb;
}

function countUndeclaredRoles(theme: Theme): number {
  const undeclared = ROLE_NAMES.filter((name) => !(name in theme));
  for (const name of undeclared) console.error(`ERROR role token --color-${name} not declared`);
  return undeclared.length;
}

function passesPair(theme: Theme, [fg, bg, minRatio, label]: Pair): boolean {
  try {
    const ratio = contrastRatio(themeColor(theme, fg), themeColor(theme, bg));
    const pass = ratio >= minRatio;
    console.log(
      `${pass ? 'PASS' : 'FAIL'} ${label}: ${ratio.toFixed(RATIO_DECIMALS)}:1 (min ${minRatio}:1)`,
    );
    return pass;
  } catch (err) {
    console.error(`ERROR ${label}: ${errorMessage(err)}`);
    return false;
  }
}

function main(themePath: string | undefined): number {
  const theme = parseThemeColors(readFileSync(themePath ?? DEFAULT_THEME_PATH, 'utf8'));
  const auditRoles = themePath === undefined || ROLE_NAMES.some((name) => name in theme);

  let failures = auditRoles ? countUndeclaredRoles(theme) : 0;
  for (const pair of auditRoles ? [...PAIRS, ...ROLE_PAIRS] : PAIRS) {
    if (!passesPair(theme, pair)) failures++;
  }

  if (failures > 0) {
    console.error(`\n${failures} contrast failure(s).`);
    return FAILURE_EXIT_CODE;
  }
  console.log('\nContrast check passed.');
  return 0;
}

if (isMain(import.meta.url)) process.exit(main(process.argv[ARGV_OFFSET]));
