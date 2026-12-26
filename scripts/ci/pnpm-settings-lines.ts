const PNPM_SETTINGS_FILE = 'pnpm-workspace.yaml';
const LINE_BREAK = /\r?\n/;
const BLANK_OR_COMMENT_LINE = /^[ \t]*(#.*)?$/;
const TOP_KEY_LINE = /^([A-Za-z][\w-]*):(?:[ \t]+(.*))?$/;
const COLUMN_ZERO_ITEM = /^- /;
const INDENTED_LINE = /^ +/;
const COMPLETE_VALUE = /^('(?:[^']|'')*'|"(?:[^"\\]|\\.)*"|[^'"{[].*|\{.*\}|\[.*\])$/;
const EMPTY_VALUE = /^(\{\})?[ \t]*(#.*)?$/;
const QUOTED = `'(?:[^']|'')*'|"[^"\\\\]*"`;
const PLAIN_START = `[^\\s'"#&*!|>{}\\[\\]%@\`?,:-]`;
const ENTRY_LINE = new RegExp(
  `^( +)(${QUOTED}|${PLAIN_START}[^#]*?):[ \\t]+(${QUOTED}|${PLAIN_START}[^#]*?)(?:[ \\t]+#.*)?[ \\t]*$`,
);
const SURROUNDING_QUOTES = /^(['"])(.*)\1$/;

export interface SettingsBlock {
  lines: string[];
  entries: Map<string, string>;
}

interface TopKey {
  name: string;
  value: string;
  body: { text: string; line: number }[];
  line: number;
}

function refuse(line: number, text: string): never {
  throw new Error(
    `${PNPM_SETTINGS_FILE} line ${line} has a form this reader does not read, so a change of ` +
      'overrides, patchedDependencies or allowBuilds could pass unseen. Write plain keys at the ' +
      `start of the line, one "name: value" each, with no anchor or alias: ${JSON.stringify(text)}`,
  );
}

function topKeys(text: string): TopKey[] {
  const keys: TopKey[] = [];
  text.split(LINE_BREAK).forEach((content, index) => {
    const line = index + 1;
    if (BLANK_OR_COMMENT_LINE.test(content)) return;
    const open = keys.at(-1);
    if (open !== undefined && (INDENTED_LINE.test(content) || COLUMN_ZERO_ITEM.test(content))) {
      open.body.push({ text: content, line });
      return;
    }
    const match = TOP_KEY_LINE.exec(content);
    const [, name, value = ''] = match ?? [];
    if (name === undefined || keys.some((key) => key.name === name)) refuse(line, content);
    if (value !== '' && !value.startsWith('#') && !COMPLETE_VALUE.test(value))
      refuse(line, content);
    keys.push({ name, value, body: [], line });
  });
  return keys;
}

const unquoted = (text: string): string => SURROUNDING_QUOTES.exec(text)?.[2] ?? text;

function entriesOf(key: TopKey): Map<string, string> {
  const keyLine = `${key.name}: ${key.value}`;
  if (!EMPTY_VALUE.test(key.value)) refuse(key.line, keyLine);
  const entries = new Map<string, string>();
  let indent: string | undefined;
  for (const { text, line } of key.body) {
    const [, spaces, name, value] = ENTRY_LINE.exec(text) ?? [];
    indent ??= spaces;
    if (spaces === undefined || spaces !== indent || name === undefined || value === undefined) {
      refuse(line, text);
    }
    entries.set(unquoted(name), unquoted(value));
  }
  return entries;
}

export function settingsBlocks(text: string, names: readonly string[]): SettingsBlock[] {
  const keys = topKeys(text);
  return names.map((name) => {
    const key = keys.find((candidate) => candidate.name === name);
    if (key === undefined) return { lines: [], entries: new Map() };
    const head = key.value === '' ? `${name}:` : `${name}: ${key.value}`;
    return { lines: [head, ...key.body.map((entry) => entry.text)], entries: entriesOf(key) };
  });
}
