const EMAIL_PATTERN =
  /[A-Za-z0-9._%+-]{1,64}?(?:@|%40)(?:[A-Za-z0-9-]{1,63}\.){1,8}[A-Za-z]{2,24}/g;
const WEB_TOKEN_PATTERN = /\beyJ[\w-]{4,2048}\.[\w-]{4,4096}\.[\w-]{0,1024}/g;
const BEARER_PATTERN = /\b(Bearer\s{1,4})[\w.~+/=-]{8,}/gi;
const PREFIXED_KEY_PATTERN =
  /\b(?:sk|pk|rk|re|ghp|gho|ghs|github_pat|xox[abp])[-_](?=[\w-]{0,200}\d)[\w-]{16,}/g;
const NAMED_SECRET_PATTERN =
  /((?:token|secret|password|passwd|signature|api[_-]?key)["']?\s{0,4}[=:]\s{0,4}["']?)[^\s"'&,;<>]{8,}/gi;
const EMAIL_PLACEHOLDER = '<email>';
const TOKEN_PLACEHOLDER = '<token>';

export function withoutSecrets(text: string): string {
  return text
    .replace(EMAIL_PATTERN, EMAIL_PLACEHOLDER)
    .replace(WEB_TOKEN_PATTERN, TOKEN_PLACEHOLDER)
    .replace(BEARER_PATTERN, `$1${TOKEN_PLACEHOLDER}`)
    .replace(PREFIXED_KEY_PATTERN, TOKEN_PLACEHOLDER)
    .replace(NAMED_SECRET_PATTERN, `$1${TOKEN_PLACEHOLDER}`);
}
