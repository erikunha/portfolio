const EMAIL_PATTERN =
  /[\p{L}\p{M}\p{N}._%+-]{1,64}?(?:@|%40)((?:[\p{L}\p{M}\p{N}-]{1,63}\.){1,8}[\p{L}\p{M}]{2,24})/gu;
const FILE_NAME_DOMAIN = /\.(?:png|jpe?g|gif|webp|avif|svg|ico|js|mjs|cjs|jsx|tsx|css|json|map)$/i;
const PRERELEASE_DOMAIN = /^\d+\.\d+\.\d+-/;
const URL_USER_INFO_PATTERN = /([a-z][a-z0-9+.-]{0,30}:\/\/)[^\s/?#"'<>]{1,256}@/gi;
const WEB_TOKEN_PATTERN = /\beyJ[\w-]{4,2048}\.[\w-]{4,4096}\.[\w-]{0,1024}/g;
const AUTHORIZATION_PATTERN =
  /(authorization["']?\s{0,4}[:=]\s{0,4}["']?((?:basic|bearer|token|apikey|digest)\s{1,4})?)[\w.~+/=-]{8,}/gi;
const BEARER_PATTERN = /\b(Bearer\s{1,4})([\w.~+/=-]{8,})/gi;
const BEARER_PROSE = /^[a-z]+\.?$/;
const PREFIXED_KEY_PATTERN =
  /\b(?:sk|pk|rk|re|ghp|gho|ghs|github_pat|xox[abp]|whsec)[-_](?=[\w-]{0,200}\d)[\w-]{16,}/g;
const MIN_SECRET_CHARS = 8;
const MIN_PASSWORD_CHARS = 4;
const PASSWORD_NAME = 'password|passwd|pwd';
const SECRET_NAME = `(?:${PASSWORD_NAME}|secret|token|signature|session|credentials?|api[_-]?key|access[_-]?key|private[_-]?key|(?:auth|authorization|otp|verification)[_-]?code)(?:[_-]?(?:access|key|id|token|secret|value)){0,3}`;
const VALUE_CHAR = String.raw`[^\s"'&,;<>]`;
const QUOTED_PASSWORD_PATTERN = new RegExp(
  `((?:${PASSWORD_NAME})["']?\\s{0,4}[=:]\\s{0,4}(["']))(?:(?!\\2)[^\\n]){${MIN_PASSWORD_CHARS},256}(?=\\2|$)`,
  'gim',
);
const NAMED_SECRET_PATTERN = new RegExp(
  `(${SECRET_NAME}["']?\\s{0,4}(?:[=:]|%3D|%3A)\\s{0,4}["']?)((?:${VALUE_CHAR}|[,;](?=${VALUE_CHAR}))+)`,
  'gi',
);
const PASSWORD_KEY = new RegExp(`^(?:${PASSWORD_NAME})`, 'i');
const COLON_SEPARATOR = /:|%3A/i;
const QUOTE = /["']/;
const MAX_WORD_CHARS = 40;
const WORD_VALUE = /^[(:]{0,2}[A-Za-z]+(?:[-_'][A-Za-z]+)*[.!?:)\]}]*$/;
const POSITION_VALUE = /^\d{1,7}(?::\d{1,7})+\)?$/;
const QUERY_SECRET_PATTERN = new RegExp(
  `((?<=[?&#]|%3F|%26)(?:code|key|sid|auth)(?:=|%3D))${VALUE_CHAR}{${MIN_SECRET_CHARS},}`,
  'gi',
);
const NAMED_CODE_PATTERN = new RegExp(
  `((?<![\\w-])code=)(${VALUE_CHAR}{${MIN_SECRET_CHARS},})`,
  'gi',
);
const DIGIT = /\d/;
const LOWER_CASE_LETTER = /[a-z]/;
const NATIONAL_ID_PATTERN = /(?<![\w.])\d{3}\.\d{3}\.\d{3}-\d{2}(?!\w)/g;
const INTERNATIONAL_PHONE_PATTERN = /(?<![\w.+])(?:\+|%2B)\d(?:[ ().-]{0,2}\d){9,14}(?!\d)/gi;
const AREA_CODE_PHONE_PATTERN = /\(\d{2}\) ?\d{4,5}-\d{4}(?!\d)/g;
const EMAIL_PLACEHOLDER = '<email>';
const TOKEN_PLACEHOLDER = '<token>';
const ID_PLACEHOLDER = '<id>';
const PHONE_PLACEHOLDER = '<phone>';

const RUN_PATTERN = /\S+/g;
const LOCATION_START = /:\/\/|(?:^|[(@])[\w.~-]{0,64}\//;
const QUERY_OR_FRAGMENT_START = /[?#]/;
const POSITION_TAIL = /(?::\d+){0,2}\)?,?$/;

function emailOrFileName(match: string, domain: string): string {
  return FILE_NAME_DOMAIN.test(domain) || PRERELEASE_DOMAIN.test(domain)
    ? match
    : EMAIL_PLACEHOLDER;
}

function isPlainValue(value: string): boolean {
  return POSITION_VALUE.test(value) || (value.length <= MAX_WORD_CHARS && WORD_VALUE.test(value));
}

function namedSecret(match: string, lead: string, value: string): string {
  const isPassword = PASSWORD_KEY.test(lead);
  const isProseShaped = COLON_SEPARATOR.test(lead) && !QUOTE.test(lead);
  const minimum = isPassword && !isProseShaped ? MIN_PASSWORD_CHARS : MIN_SECRET_CHARS;
  if (value.length < minimum) return match;
  if (isProseShaped && !isPassword && isPlainValue(value)) return match;
  return `${lead}${TOKEN_PLACEHOLDER}`;
}

export function withoutSecrets(text: string): string {
  return text
    .replace(URL_USER_INFO_PATTERN, `$1${TOKEN_PLACEHOLDER}@`)
    .replace(EMAIL_PATTERN, emailOrFileName)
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
    .replace(QUOTED_PASSWORD_PATTERN, `$1${TOKEN_PLACEHOLDER}`)
    .replace(NAMED_SECRET_PATTERN, namedSecret)
    .replace(QUERY_SECRET_PATTERN, `$1${TOKEN_PLACEHOLDER}`)
    .replace(NAMED_CODE_PATTERN, (match, lead: string, value: string) =>
      DIGIT.test(value) && LOWER_CASE_LETTER.test(value) ? `${lead}${TOKEN_PLACEHOLDER}` : match,
    )
    .replace(NATIONAL_ID_PATTERN, ID_PLACEHOLDER)
    .replace(INTERNATIONAL_PHONE_PATTERN, PHONE_PLACEHOLDER)
    .replace(AREA_CODE_PHONE_PATTERN, PHONE_PLACEHOLDER);
}

function withoutQuery(run: string): string {
  const location = run.search(LOCATION_START);
  if (location === -1) return run;
  const query = run.slice(location).search(QUERY_OR_FRAGMENT_START);
  if (query === -1) return run;
  const end = location + query;
  return `${run.slice(0, end)}${POSITION_TAIL.exec(run.slice(end))?.[0] ?? ''}`;
}

export function withoutUrlQueries(text: string): string {
  return text.replace(RUN_PATTERN, withoutQuery);
}
