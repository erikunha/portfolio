const EMAIL_PATTERN =
  /(?:[\p{L}\p{M}\p{N}._%+-]|(?<=[\p{L}\p{N}])['’](?=\p{L})){1,64}?(?:@|%40)((?:[\p{L}\p{M}\p{N}-]{1,63}\.){1,8}[\p{L}\p{M}]{2,24})/gu;
const FILE_NAME_DOMAIN = /\.(?:png|jpe?g|gif|webp|avif|svg|ico|js|mjs|cjs|jsx|tsx|css|json|map)$/i;
const PRERELEASE_DOMAIN = /^\d+\.\d+\.\d+-/;
const URL_USER_INFO_PATTERN = /([a-z][a-z0-9+.-]{0,30}:\/\/)[^\s/?#"'<>]{1,256}@/gi;
const WEB_TOKEN_PATTERN = /\beyJ[\w-]{4,2048}\.[\w-]{4,4096}\.[\w-]{0,1024}/g;
const AUTHORIZATION_PATTERN =
  /(authorization(?:\\{0,3}["'])?\s{0,4}[:=]\s{0,4}(?:\\{0,3}["'])?((?:basic|bearer|token|apikey|digest)\s{1,4})?)[\w.~+/=-]{8,}/gi;
const BEARER_PATTERN = /\b(Bearer\s{1,4})([\w.~+/=-]{8,})/gi;
const BEARER_PROSE = /^(?:[a-z]+|[A-Za-z]+-(?:based|style|only))\.?$/;
const PREFIXED_KEY_PATTERN =
  /\b(?:sk|pk|rk|re|ghp|gho|ghs|github_pat|xox[abp]|whsec)[-_](?=[\w-]{0,200}\d)[\w-]{16,}/g;
const VENDOR_KEY_PATTERN =
  /(?<![A-Za-z0-9])(?:(?:AKIA|ASIA)[A-Z0-9]{16,}|AIza[\w-]{30,}|glpat-[\w-]{16,}|npm_[A-Za-z0-9]{30,})/g;
const MIN_SECRET_CHARS = 8;
const MIN_PASSWORD_CHARS = 4;
const PASSWORD_NAME = 'password|passwd|pwd|senha';
const ENGLISH_NAME =
  'secret|token|signature|session|credentials?|api[_-]?key|access[_-]?key|private[_-]?key|(?:auth|authorization|otp|verification)[_-]?code';
const PORTUGUESE_NAME =
  'segredo|assinatura|sess(?:ão|ao)|credencia(?:l|is)|chave[_ -]?(?:de[_ -]?)?(?:api|acesso|secreta|privada)|chave(?==|%3D)|c[oó]digo[_ ]de[_ ](?:autoriza[cç][aã]o|verifica[cç][aã]o)';
const NAME_SUFFIX = '(?:[_-]?(?:access|key|id|token|secret|value|atual|acesso)){0,3}';
const SECRET_NAME = `(?:${PASSWORD_NAME}|${ENGLISH_NAME}|${PORTUGUESE_NAME})${NAME_SUFFIX}`;
const CODE_NAME = 'code|c[oó]digo';
const VALUE_CHAR = String.raw`[^\s"'&,;<>]`;
const QUOTE_MARK = String.raw`\\{0,3}["']`;
const ESCAPED_QUOTE_AHEAD = String.raw`(?!\\{1,3}["'])`;
const DIGIT_GROUPS = String.raw`(?: {1,3}(?:- {1,3})?\(?\d[\d().-]*(?![A-Za-z_\d]))*`;
const QUOTED_PASSWORD_PATTERN = new RegExp(
  `((?:${PASSWORD_NAME})${NAME_SUFFIX}(?:${QUOTE_MARK})?\\s{0,4}[=:]\\s{0,4}(${QUOTE_MARK}))(?:(?!(?<!\\\\)\\2)[^\\n]){${MIN_PASSWORD_CHARS},}(?=\\2|$)`,
  'gim',
);
const NAMED_SECRET_PATTERN = new RegExp(
  `(${SECRET_NAME}(?:${QUOTE_MARK})?\\s{0,4}(?:[=:]|%3D|%3A)\\s{0,4}(?:${QUOTE_MARK})?)((?:${ESCAPED_QUOTE_AHEAD}${VALUE_CHAR}|[,;](?=${VALUE_CHAR}))+)(${DIGIT_GROUPS})`,
  'gi',
);
const PASSWORD_KEY = new RegExp(`^(?:${PASSWORD_NAME})`, 'i');
const COLON_SEPARATOR = /:|%3A/i;
const QUOTE = /["']/;
const MAX_WORD_CHARS = 40;
const WORD_VALUE = /^[(:]{0,2}\p{L}[\p{L}\p{M}]*(?:[-_'][\p{L}\p{M}]+)*[.!?:)\]}]*$/u;
const PASSWORD_PROSE =
  /^(?:required|missing|invalid|incorrect|forgotten|passkeys?(?:\/webauthn)?|obrigatóri[ao]|inválid[ao]|incorret[ao]|esquecid[ao]|ausente)[.!?)\]}]*$/i;
const DIGITS_VALUE = /^[\d().+-]+$/;
const BARE_KEY_LEAD = /^chave["']?\s{0,4}(?:=|%3D)/i;
const TRANSLATION_KEY = /^[a-z][a-zA-Z_-]*(?:\.(?:[a-zA-Z_-]+|\d{1,3}))+[.)\]}]*$/;
const POSITION_VALUE = /^\d{1,7}(?::\d{1,7})+\)?$/;
const QUERY_SECRET_PATTERN = new RegExp(
  `((?<=[?&#]|%3F|%26)(?:code|codigo|key|sid|auth)(?:=|%3D))${VALUE_CHAR}{${MIN_SECRET_CHARS},}`,
  'gi',
);
const NAMED_CODE_PATTERN = new RegExp(
  `((?<![\\w-])(?:${CODE_NAME})=)(${VALUE_CHAR}{${MIN_SECRET_CHARS},})`,
  'gi',
);
const DIGIT = /\d/;
const LOWER_CASE_LETTER = /[a-z]/;
const NATIONAL_ID_PATTERN = /(?<![\w.])\d{3}\.?\d{3}\.?\d{3}-\d{2}(?!\w)/g;
const INTERNATIONAL_PHONE_PATTERN = /(?<![\w.+])(?:\+|%2B)\d(?:[ ().-]{0,2}\d){9,14}(?!\d)/gi;
const AREA_CODE_PHONE_PATTERN =
  /\(\d{2}\) ?(?:\d{4,5}-\d{4}|9\d{4}[ .]?\d{4}|[2-5]\d{3}[ .]\d{4})(?!\d)/g;
const BRAZILIAN_MOBILE_PATTERN =
  /(?<![A-Za-z0-9]|\d[.,]|[\dA-Fa-f]{4}-[\dA-Fa-f]{4}-)(?:[1-9]{2}(?: ?- ?|[ .])?9[ .]?\d{4}(?: ?- ?|[ .])?\d{4}|9\d{4}-\d{4})(?![A-Za-z0-9]|[.,]\d)/g;
const BRAZILIAN_LANDLINE_PATTERN =
  /(?<![A-Za-z0-9]|\d[.,]|[\dA-Fa-f]{4}-[\dA-Fa-f]{4}-)[1-9]{2}[ -](?:2[1-9]\d{2}|[3-5]\d{3})-\d{4}(?![A-Za-z0-9]|[.,]\d)/g;
const EMAIL_PLACEHOLDER = '<email>';
const TOKEN_PLACEHOLDER = '<token>';
const ID_PLACEHOLDER = '<id>';
const PHONE_PLACEHOLDER = '<phone>';

const RUN_PATTERN = /\S+/g;
const PIECE_END_PATTERN = /(["'`](?=[,)\]}:;.]|$)|[<>])/;
const URL_LEAD = /:\/\//;
const ROUTE_GROUP = String.raw`\((?:\.{1,3}\)|[\p{L}\p{N}_-]+\)(?=[/?#:.]|$))`;
const ROUTE_PARAMETER = String.raw`\[{1,2}(?:\.{3})?[\p{L}\p{N}_-]+\]{1,2}(?=[/?#:.]|$)`;
const PATH_SEGMENT_START = `[\\p{L}\\p{N}_%.~@-]|${ROUTE_GROUP}|${ROUTE_PARAMETER}`;
const ROOTED_PATH_LEAD = new RegExp(
  `(?:^|[("'\`=@<[])\\.{0,2}/(?=${PATH_SEGMENT_START}|[?#/])`,
  'u',
);
const RELATIVE_PATH_LEAD = new RegExp(`^\\(?[\\w.~-]{1,64}/(?=${PATH_SEGMENT_START})`, 'u');
const QUERY_OR_FRAGMENT_START = /[?#]/;
const POSITION_TAIL = /(?::\d+){0,2}\)?,?$/;

const CUT_PLACEHOLDER = '<cut>';
const CUT_RUN_PATTERN = /(?<!\S)\S*$/;
const HEAD_UP_TO_DELIMITER = /^.*(?:["`()[\]{}<>,;:|?&#!\\]|(?<![\p{L}\p{N}.])')/su;
const CUT_PHONE_LEAD =
  /(?:(?:(?:\+|%2B)\d|\(\d{2}\))[\d ().-]{0,24}|(?<![A-Za-z0-9.])[1-9]{2}[ .-]{1,3}9[\d .-]{0,12})$/i;
const OPENER_LOOKBACK_CHARS = 64;
const SECRET_OPENER_PATTERN = new RegExp(
  [
    `(?:${SECRET_NAME}|authorization)(?:${QUOTE_MARK})?\\s{0,4}(?:[=:]|%3D|%3A)\\s{0,4}(?:${QUOTE_MARK})?`,
    `(?<![\\w-])(?:${CODE_NAME})(?:=|%3D)`,
    '(?<=[?&#]|%3F|%26)(?:codigo|key|sid|auth)(?:=|%3D)',
    '\\b(?:bearer|basic)\\s{1,4}',
    ':\\/\\/(?=[^\\s/]*$)',
  ].join('|'),
  'gi',
);

function emailOrFileName(match: string, domain: string): string {
  return FILE_NAME_DOMAIN.test(domain) || PRERELEASE_DOMAIN.test(domain)
    ? match
    : EMAIL_PLACEHOLDER;
}

function isPlainValue(value: string): boolean {
  return POSITION_VALUE.test(value) || (value.length <= MAX_WORD_CHARS && WORD_VALUE.test(value));
}

function namedSecret(match: string, lead: string, value: string, groups: string): string {
  const isPassword = PASSWORD_KEY.test(lead);
  const isNumber = isPassword && DIGITS_VALUE.test(value);
  const secret = isNumber ? `${value}${groups}` : value;
  const rest = isNumber ? '' : groups;
  const isProseShaped = COLON_SEPARATOR.test(lead) && !QUOTE.test(lead);
  const minimum = isPassword && !isProseShaped ? MIN_PASSWORD_CHARS : MIN_SECRET_CHARS;
  if (secret.length < minimum) return match;
  if (BARE_KEY_LEAD.test(lead) && TRANSLATION_KEY.test(value)) return match;
  const isProse = isPassword ? PASSWORD_PROSE.test(value) : isPlainValue(value);
  if (isProseShaped && isProse) return match;
  return `${lead}${TOKEN_PLACEHOLDER}${rest}`;
}

function withoutUrlUserInfo(text: string): string {
  return text.replace(URL_USER_INFO_PATTERN, `$1${TOKEN_PLACEHOLDER}@`);
}

function withoutTokensAndPasswords(text: string): string {
  return text
    .replace(WEB_TOKEN_PATTERN, TOKEN_PLACEHOLDER)
    .replace(AUTHORIZATION_PATTERN, (match, lead: string, scheme: string | undefined) =>
      scheme === undefined && isPlainValue(match.slice(lead.length))
        ? match
        : `${lead}${TOKEN_PLACEHOLDER}`,
    )
    .replace(BEARER_PATTERN, (match, lead: string, value: string) =>
      BEARER_PROSE.test(value) ? match : `${lead}${TOKEN_PLACEHOLDER}`,
    )
    .replace(PREFIXED_KEY_PATTERN, TOKEN_PLACEHOLDER)
    .replace(VENDOR_KEY_PATTERN, TOKEN_PLACEHOLDER)
    .replace(QUOTED_PASSWORD_PATTERN, `$1${TOKEN_PLACEHOLDER}`)
    .replace(NAMED_SECRET_PATTERN, namedSecret)
    .replace(QUERY_SECRET_PATTERN, `$1${TOKEN_PLACEHOLDER}`)
    .replace(NAMED_CODE_PATTERN, (match, lead: string, value: string) =>
      DIGIT.test(value) && LOWER_CASE_LETTER.test(value) ? `${lead}${TOKEN_PLACEHOLDER}` : match,
    );
}

export function withoutCredentials(text: string): string {
  return withoutTokensAndPasswords(withoutUrlUserInfo(text));
}

export function withoutSecrets(text: string): string {
  const withoutAddresses = withoutUrlUserInfo(text).replace(EMAIL_PATTERN, emailOrFileName);
  return withoutTokensAndPasswords(withoutAddresses)
    .replace(NATIONAL_ID_PATTERN, ID_PLACEHOLDER)
    .replace(INTERNATIONAL_PHONE_PATTERN, PHONE_PLACEHOLDER)
    .replace(AREA_CODE_PHONE_PATTERN, PHONE_PLACEHOLDER)
    .replace(BRAZILIAN_MOBILE_PATTERN, PHONE_PLACEHOLDER)
    .replace(BRAZILIAN_LANDLINE_PATTERN, PHONE_PLACEHOLDER);
}

function secretOpenerEnd(text: string, runStart: number): number | undefined {
  const from = Math.max(0, runStart - OPENER_LOOKBACK_CHARS);
  for (const opener of text.slice(from).matchAll(SECRET_OPENER_PATTERN)) {
    const end = from + opener.index + opener[0].length;
    if (end >= runStart) return end;
  }
  return undefined;
}

export function withoutCutTail(text: string, limit: number): string {
  if (text.length < limit) return text;
  const runStart = text.search(CUT_RUN_PATTERN);
  const delimited = HEAD_UP_TO_DELIMITER.exec(text.slice(runStart))?.[0] ?? '';
  const end = secretOpenerEnd(text, runStart) ?? runStart + delimited.length;
  return `${text.slice(0, end).replace(CUT_PHONE_LEAD, '')}${CUT_PLACEHOLDER}`;
}

function locationOf(piece: string): number {
  const found = [piece.search(URL_LEAD), piece.search(ROOTED_PATH_LEAD)].filter(
    (index) => index !== -1,
  );
  return found.length ? Math.min(...found) : piece.search(RELATIVE_PATH_LEAD);
}

function withoutPieceQuery(piece: string): string {
  const location = locationOf(piece);
  if (location === -1) return piece;
  const query = piece.slice(location).search(QUERY_OR_FRAGMENT_START);
  if (query === -1) return piece;
  const end = location + query;
  return `${piece.slice(0, end)}${POSITION_TAIL.exec(piece.slice(end))?.[0] ?? ''}`;
}

function withoutQuery(run: string): string {
  return run.split(PIECE_END_PATTERN).map(withoutPieceQuery).join('');
}

export function withoutUrlQueries(text: string): string {
  return text.replace(RUN_PATTERN, withoutQuery);
}
