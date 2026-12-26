import { withinCleaningLimit } from '@/lib/log/redact';

export const EMAIL_PLACEHOLDER = '[redacted-email]';

export const PHONE_PLACEHOLDER = '[redacted-phone]';

const ID_PLACEHOLDER = '[redacted-id]';

const PHONE_MIN_DIGITS = 9;
const SINGLE_RUN_MAX_DIGITS = 15;
const MAX_IPV4_OCTET = 255;
const LIST_NUMBER_DIGITS = 7;
const BUILD_VERSION_PARTS = 4;
const RELEASE_VERSION_PARTS = 3;
const SCORE_LIST_MAX_ITEMS = 4;
const LIST_DELIMITER = ' / ';
const SLASH = / ?\/ ?/;

const LOCAL_CHAR = String.raw`[\p{L}\p{M}\p{N}.!#$%&'*+/=?^_\x60{|}~’-]`;
const DOMAIN_CHAR = String.raw`[\p{L}\p{M}\p{N}-]`;
const EMAIL_RE = new RegExp(
  `((?:(?!%40)${LOCAL_CHAR})+)((?:@|%40)${DOMAIN_CHAR}+(?:\\.${DOMAIN_CHAR}+)*\\.\\p{L}${DOMAIN_CHAR}*)?`,
  'gu',
);
const OPENING_PUNCTUATION = /^['’\x60*{]+/;

const SEPARATOR = String.raw`(?:[\s.\-\u2010-\u2015\u2212/()_]|(?<!\s)\*|(?<=\s)\*(?!\s)|%20)`;
const UUID = String.raw`[\da-f]{8}-[\da-f]{4}-[\da-f]{4}-[\da-f]{4}-[\da-f]{12}`;
const COMMIT_ID = String.raw`(?<![\da-f])[\da-f]{40}(?![\da-f])`;
const OPAQUE_ID = `${UUID}|${COMMIT_ID}`;
const NUMBER_RE = new RegExp(
  `(${OPAQUE_ID})|(?:\\(?(?:\\+|%2B))?\\(?\\d(?:${SEPARATOR}{0,5}(?!${OPAQUE_ID})\\d)*`,
  'giu',
);

const ENCODED_SPACE = /%20/g;
const DASHES = /[\u2010-\u2015\u2212]/g;
const SPACES = /\s+/g;
const PLUS_SIGN = /\+|%2B/i;
const NOT_DIGITS = /\D/g;
const DIGITS_ONLY = /^\d+$/;

const YEAR = String.raw`(?:19|20)\d{2}`;
const MONTH = '(?:0[1-9]|1[0-2])';
const DAY = String.raw`(?:0[1-9]|[12]\d|3[01])`;
const DAY_AFTER_TWELFTH = String.raw`(?:1[3-9]|2\d|3[01])`;
const DATE = `(?:${YEAR}[-/]${MONTH}[-/]${DAY}|(?:${DAY}/)?${MONTH}/${YEAR}|${MONTH}/${DAY_AFTER_TWELFTH}/${YEAR})`;
const TIME_STAMP = String.raw`(?:[01]\d|2[0-3])[0-5]\d[0-5]\d`;
const HOUR = String.raw`(?:[01]?\d|2[0-3])`;
const COUNT = `(?:(?!9\\d{8}(?!\\d))[1-9]\\d{0,2}0{6}|${YEAR}${MONTH}${DAY})`;
const AMOUNT = String.raw`[1-9]\d{0,2}(?:[ ._]\d{3})*[ ._]000`;
const NINE_DIGIT_MOBILE = String.raw`9\d{2}[ ._]\d{3}[ ._]\d{3}$`;
const LABEL = String.raw`(?:[1-9]\d{0,2}|\d{1,4}(?:\.\d{1,4}){2})`;

const CPF_SHAPE = /^\(?\d{3}[. ]?\d{3}[. ]?\d{3} ?- ?\d{2}$/;
const DATE_ONLY = new RegExp(`^\\(?${DATE}$`);
const SCORE = /^\(?(?:100|\d{1,2})$/;
const AREA_OR_TRUNK = /^\(?(?:0|\d{1,2}\)?$)/;
const KEPT_SHAPES: readonly RegExp[] = [
  /^\d{2}\.\d{3}\.\d{3}\/\d{4}-\d{2}$/,
  new RegExp(`^\\(?${YEAR}(?:[ ()./*_-]{1,5}${YEAR})+(?:[ (]{1,2}\\d{1,2})?$`),
  new RegExp(`^\\(?${DATE}(?:[ ()/*_-]{1,5}${DATE})*(?: ${HOUR})?$`),
  new RegExp(`^${LABEL} \\(?${DATE}$`),
  new RegExp(`^(?:[1-9]\\d{0,2} )?${COUNT}(?: ${COUNT})*$`),
  new RegExp(`^(?!${NINE_DIGIT_MOBILE})[1-9]\\d{0,2}(?:[ ._]\\d{3})*(?:[ ._]000){2}$`),
  new RegExp(`^${AMOUNT}(?: ?- ?${AMOUNT})+$`),
  /^\d\.(?:\d{1,9}|\d{12,})$/,
  /^[1-9]\d{0,2}(?:_\d{3})+$/,
  new RegExp(`^${YEAR}${MONTH}${DAY}[_-]${TIME_STAMP}$`),
];

function digitCount(text: string): number {
  return text.replace(NOT_DIGITS, '').length;
}

function isVersion(token: string): boolean {
  const parts = token.split('.');
  if (!parts.every((part) => DIGITS_ONLY.test(part))) return false;
  if (parts.length === RELEASE_VERSION_PARTS) return parts[2]?.length === 1;
  return (
    parts.length === BUILD_VERSION_PARTS &&
    parts[1] === '0' &&
    parts.some((part) => Number(part) > MAX_IPV4_OCTET)
  );
}

function isListItem(part: string): boolean {
  return digitCount(part) < LIST_NUMBER_DIGITS || DATE_ONLY.test(part) || isVersion(part);
}

function isPlainList(shape: string): boolean {
  const parts = shape.split(SLASH);
  if (parts.length === 1) return false;
  if (parts.length <= SCORE_LIST_MAX_ITEMS && parts.every((part) => SCORE.test(part))) return true;
  const [first = ''] = parts;
  return !AREA_OR_TRUNK.test(first) && parts.every(isListItem);
}

function classify(candidate: string): 'id' | 'keep' | 'phone' {
  const shape = candidate.replace(ENCODED_SPACE, ' ').replace(DASHES, '-').replace(SPACES, ' ');
  const digits = digitCount(shape.split(PLUS_SIGN).join(''));
  if (digits < PHONE_MIN_DIGITS) return 'keep';
  if (PLUS_SIGN.test(shape)) return 'phone';
  if (CPF_SHAPE.test(shape)) return 'id';
  if (digits > SINGLE_RUN_MAX_DIGITS && digits === shape.length) return 'keep';
  if (KEPT_SHAPES.some((kept) => kept.test(shape)) || isPlainList(shape)) return 'keep';
  return shape.split(' ').every(isVersion) ? 'keep' : 'phone';
}

function redactPart(part: string): string {
  const finding = classify(part);
  if (finding === 'keep') return part;
  return finding === 'id' ? ID_PLACEHOLDER : PHONE_PLACEHOLDER;
}

function redactNumber(candidate: string): string {
  const parts = candidate.split(LIST_DELIMITER);
  const isList = parts.every((part) => digitCount(part) >= PHONE_MIN_DIGITS);
  return (isList ? parts : [candidate]).map(redactPart).join(LIST_DELIMITER);
}

function redactEmail(match: string, local: string, domain: string | undefined): string {
  if (domain === undefined) return match;
  const address = local.replace(OPENING_PUNCTUATION, '');
  if (address === '') return match;
  return `${local.slice(0, local.length - address.length)}${EMAIL_PLACEHOLDER}`;
}

export function redactPii(text: string): string {
  return withinCleaningLimit(text)
    .replace(EMAIL_RE, redactEmail)
    .replace(NUMBER_RE, (match, uuid: string | undefined) => uuid ?? redactNumber(match));
}
