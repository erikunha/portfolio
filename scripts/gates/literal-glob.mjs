const GLOB_METACHARACTER = /[()[\]{}*?,]/g;
const COMMA = ',';
const COMMA_WITHOUT_BRACE_EXPANSION = '[^\u0000-+--\u{10ffff}]';

export function literalGlob(file) {
  return file.replace(GLOB_METACHARACTER, (symbol) =>
    symbol === COMMA ? COMMA_WITHOUT_BRACE_EXPANSION : `[${symbol}]`,
  );
}
