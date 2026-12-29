const DEFINE = /#define (\w+) (.+)\n/g;
const IDENTIFIER = /(?<![.\w])[A-Za-z_]\w*/g;
const DOUBLE_SWIZZLE = /(U\[\d\])\.xy\.([xy])/g;
const JOINABLE_END = /[;{}]$/;

const SHORT_NAMES: Readonly<Record<string, string>> = {
  item: 'it',
  toCam: 'W',
  toPx: 'P',
  clipOf: 'K',
  fogOf: 'G',
  ease: 'S',
  corner: 'O',
  vP: 'f',
  vColor: 'V',
  vInfo: 'I',
  vFace: 'J',
  vKind: 'H',
  bright: 'br',
  floors: 'fl',
  column: 'cn',
  level: 'lv',
  cover: 'cv',
  point: 'pt',
  mast: 'ms',
  turn: 'tn',
  tone: 'to',
  near: 'nr',
  order: 'od',
  face: 'fc',
  kind: 'kd',
  color: 'co',
  glow: 'gl',
  size: 'sz',
  slot: 'st',
  lamp: 'lm',
  wall: 'wl',
  fog: 'fg',
  cols: 'cs',
  eye: 'ey',
  see: 'se',
  depth: 'de',
  kept: 'kp',
};

function inlineDefines(source: string): string {
  return [...source.matchAll(DEFINE)].reduce(
    (out, [, name, value]) => out.replace(new RegExp(`(?<!\\w)${name}\\b`, 'g'), value ?? ''),
    source.replace(DEFINE, ''),
  );
}

function joinLines(source: string): string {
  return source
    .split('\n')
    .filter(Boolean)
    .map((line, at, lines) => {
      if (line.startsWith('#')) return `${line}\n`;
      if (at < lines.length - 1 && !JOINABLE_END.test(line)) {
        throw new Error(`glsl line cannot be joined: ${line}`);
      }
      return line;
    })
    .join('');
}

const shortened = (name: string): string =>
  Object.hasOwn(SHORT_NAMES, name) ? (SHORT_NAMES[name] as string) : name;

export function minifyGlsl(sources: readonly string[]): string[] {
  const used = new Set(sources.join('\n').match(IDENTIFIER));
  const clash = Object.values(SHORT_NAMES).find((short) => used.has(short));
  if (clash) throw new Error(`glsl name already in use: ${clash}`);
  return sources.map((source) =>
    joinLines(inlineDefines(source))
      .replace(DOUBLE_SWIZZLE, '$1.$2')
      .replace(IDENTIFIER, shortened),
  );
}
