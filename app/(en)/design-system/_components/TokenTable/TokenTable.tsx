import {
  aliasTarget,
  displayTokenValue,
  getThemeTokens,
  type ThemeToken,
  type ThemeTokenScope,
  tokensWithPrefix,
} from '@/app/(en)/design-system/_lib/theme-tokens';
import { LabelledTable } from '../LabelledTable';

const TOKEN_HEADER = 'Token';
const UTILITY_HEADER = 'Utility';
const VALUE_HEADER = 'Value';
const SIZE_HEADER = 'Size';
const USAGE_HEADER = 'Usage';
const ROLE_HEADER = 'Role';
const RESOLVES_HEADER = 'Resolves to';
const USE_HEADER = 'Use';
const STEP_HEADER = 'Step';
const MIN_WIDTH_HEADER = 'Min width';
const PIXEL_WIDTH_HEADER = 'At a 16px root';
const BELOW_HEADER_PREFIX = 'Below ';
const FROM_HEADER_PREFIX = 'From ';
const STEP_PLACEHOLDER = '{step}';
const COLOR_PREFIX = '--color-';
const VIEWPORT_PREFIX = 'viewport-';
const NO_VALUE = 'n/a';
const CUSTOM_PROPERTY_LEAD = /^--/;
const COLOR_ROLE_LEAD = /^color-/;

type Usage = Record<string, string>;

type Selection = {
  prefix?: string;
  names?: string[];
  exclude?: string[];
  scope?: ThemeTokenScope;
  sortByValue?: boolean;
};

function bare(name: string): string {
  return name.replace(CUSTOM_PROPERTY_LEAD, '');
}

function firstByName(tokens: ThemeToken[]): ReadonlyMap<string, ThemeToken> {
  return new Map(tokens.toReversed().map((token) => [bare(token.name), token]));
}

function select(tokens: ThemeToken[], selection: Selection): ThemeToken[] {
  const { prefix, names, exclude = [], scope, sortByValue } = selection;
  const baseByName = firstByName(tokens.filter((token) => !token.minWidth));
  const picked = names
    ? names.map((name) => baseByName.get(name))
    : tokensWithPrefix(tokens, prefix ?? '', scope);
  const excluded = new Set(exclude);
  const found = picked.filter(
    (token): token is ThemeToken => token !== undefined && !excluded.has(bare(token.name)),
  );
  if (names && found.length !== names.length) {
    const foundNames = new Set(found.map((token) => bare(token.name)));
    const missing = names.filter((name) => !foundNames.has(name));
    throw new Error(`theme.css declares no token named ${missing.map((n) => `--${n}`).join(', ')}`);
  }
  return sortByValue ? [...found].sort((a, b) => Number(a.value) - Number(b.value)) : found;
}

type TableProps = { caption: string; headers: string[]; rows: (string | null)[][] };

function Table({ caption, headers, rows }: TableProps) {
  return (
    <LabelledTable caption={caption}>
      <thead>
        <tr>
          {headers.map((header) => (
            <th key={header}>{header}</th>
          ))}
        </tr>
      </thead>
      <tbody>
        {rows.map((cells) => (
          <tr key={cells[0]}>
            {cells.map((cell, index) => (
              <td key={headers[index]}>{index === 0 ? <code>{cell}</code> : (cell ?? '')}</td>
            ))}
          </tr>
        ))}
      </tbody>
    </LabelledTable>
  );
}

type TokenTableProps = Selection & {
  caption: string;
  utility?: string;
  valueHeader?: string;
  usage?: Usage;
  source?: boolean;
};

export function TokenTable({
  caption,
  utility,
  valueHeader = VALUE_HEADER,
  usage,
  source,
  ...selection
}: TokenTableProps) {
  const tokens = getThemeTokens();
  const picked = select(tokens, selection);
  const stripped = `--${selection.prefix ?? ''}`;
  const headers = [
    TOKEN_HEADER,
    ...(utility ? [UTILITY_HEADER] : []),
    valueHeader,
    ...(source ? [SIZE_HEADER] : []),
    ...(usage ? [USAGE_HEADER] : []),
  ];
  const rows = picked.map((token) => {
    const step = token.name.startsWith(stripped)
      ? token.name.slice(stripped.length)
      : bare(token.name);
    const shown = displayTokenValue(token, tokens);
    return [
      token.name,
      ...(utility ? [utility.replace(STEP_PLACEHOLDER, step)] : []),
      source ? token.value : shown,
      ...(source ? [shown === token.value ? NO_VALUE : shown] : []),
      ...(usage ? [usage[bare(token.name)] ?? ''] : []),
    ];
  });
  return <Table caption={caption} headers={headers} rows={rows} />;
}

type RoleTableProps = { caption: string; names: string[]; usage: Usage };

export function RoleTable({ caption, names, usage }: RoleTableProps) {
  const tokens = getThemeTokens();
  const rows = select(tokens, { names: names.map((name) => `color-${name}`) }).map((token) => [
    bare(token.name).replace(COLOR_ROLE_LEAD, ''),
    aliasTarget(token, COLOR_PREFIX) ?? token.value,
    usage[bare(token.name).replace(COLOR_ROLE_LEAD, '')] ?? '',
  ]);
  return (
    <Table caption={caption} headers={[ROLE_HEADER, RESOLVES_HEADER, USE_HEADER]} rows={rows} />
  );
}

type ResponsiveTokenTableProps = {
  caption: string;
  names: string[];
  breakpoint: string;
  usage?: Usage;
};

export function ResponsiveTokenTable({
  caption,
  names,
  breakpoint,
  usage,
}: ResponsiveTokenTableProps) {
  const tokens = getThemeTokens();
  const wideByName = firstByName(tokens.filter((token) => token.minWidth === breakpoint));
  const rows = select(tokens, { names }).map((token) => {
    const wide = wideByName.get(bare(token.name));
    return [
      token.name,
      displayTokenValue(token, tokens),
      wide ? displayTokenValue(wide, tokens) : displayTokenValue(token, tokens),
      ...(usage ? [usage[bare(token.name)] ?? ''] : []),
    ];
  });
  return (
    <Table
      caption={caption}
      headers={[
        TOKEN_HEADER,
        `${BELOW_HEADER_PREFIX}${breakpoint}`,
        `${FROM_HEADER_PREFIX}${breakpoint}`,
        ...(usage ? [USAGE_HEADER] : []),
      ]}
      rows={rows}
    />
  );
}

export function ViewportTable({ caption, usage }: { caption: string; usage: Usage }) {
  const tokens = getThemeTokens();
  const steps = tokensWithPrefix(tokens, VIEWPORT_PREFIX);
  const rows = steps.map((token) => {
    const step = token.name.replace(`--${VIEWPORT_PREFIX}`, '');
    return [token.name, token.value, displayTokenValue(token, tokens), usage[step] ?? ''];
  });
  return (
    <Table
      caption={caption}
      headers={[STEP_HEADER, MIN_WIDTH_HEADER, PIXEL_WIDTH_HEADER, USAGE_HEADER]}
      rows={rows}
    />
  );
}
