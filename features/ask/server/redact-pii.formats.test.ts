import { describe, expect, it } from 'vitest';
import { redactPii } from './redact-pii';

describe('redactPii replaces a whole email address and keeps the text around it', () => {
  it.each([
    ['write to jane.doe+recruiting@example.com today.', 'write to [redacted-email] today.'],
    ['sou maria92@4devs.com.br, ok?', 'sou [redacted-email], ok?'],
    ['mail ana_souza@sub.example.co.uk. Thanks a lot', 'mail [redacted-email]. Thanks a lot'],
    ["sou joana.sant'anna@example.com.br, ok?", 'sou [redacted-email], ok?'],
    ['from conor.o’brien@example.ie now', 'from [redacted-email] now'],
    [`sou ${'joão.conceição'.normalize('NFD')}@example.com aqui`, 'sou [redacted-email] aqui'],
    ["my address is 'jane@example.com' ok", "my address is '[redacted-email]' ok"],
    ['write **jane@example.com** now', 'write **[redacted-email]** now'],
    ['ask john&jane@example.com today', 'ask [redacted-email] today'],
    ["ask james'@example.com today", 'ask [redacted-email] today'],
    ['open mailto:jane%40example.com now', 'open mailto:[redacted-email] now'],
    ["a@b.cd'e@f.gh", "[redacted-email]'[redacted-email]"],
  ])('%s', (text, expected) => {
    expect(redactPii(text)).toBe(expected);
  });
});

describe('redactPii replaces a whole phone number and keeps the text around it', () => {
  it.each([
    '07911 123456',
    '07911-123456',
    '+44 7911 123456',
    '01632 960983',
    '+44 1632 960983',
    '+44 20 7946 0958',
    '(11) 99999-9999',
    '(11)  99999-9999',
    '(11)99999-9999',
    '(21)3333-4444',
    '11 - 99999-9999',
    '(11) 99999 - 9999',
    '11/99999-9999',
    '11 99999 9999',
    '11 999999999',
    '11-999999999',
    '11 987000000',
    '11 33334444',
    '(11)999999999',
    '11999999999',
    '99999-9999',
    '912345678',
    '912 345 678',
    '11 99999\u20139999',
    '11 99999\u20119999',
    '11\u00a099999\u22129999',
    '+55 (11) 99999-9999',
    '+55(11)99999-9999',
    '+55 11 9 99999999',
    '+55 11 999999999',
    '+5511999999999',
    '+351 912 345678',
    '(+351)912345678',
    '+1 415 5552671',
    '+1-415-555-2671',
    '(415) 555 2671',
    '(415)555-2671',
    '415.555.2671',
    '4155552671',
    '123456789012345',
    '12345678909',
    '(415) - 555 2671',
    '(11) - 3333-4444',
    '1 - (415) - 555 - 2671',
    '11  -  3333-4444',
    '(11)\r\n 3333-4444',
    '11_99999_9999',
    '06/12/34/56/78',
    '11 / 98 / 76 / 54 / 32',
    '912 000 000',
    '0151 / 234 567 89',
    '11 / 99999-9999',
    '11999999999 11988887777',
    '55.11.99999.9999',
  ])('%s', (number) => {
    expect(redactPii(`ligue ${number} hoje`)).toBe('ligue [redacted-phone] hoje');
  });

  it.each([
    ['415-555-2671x123', '[redacted-phone]x123'],
    ['(415) 555-2671ext. 123', '[redacted-phone]ext. 123'],
    ['11 99999-9999ramal', '[redacted-phone]ramal'],
    ['whats11999999999', 'whats[redacted-phone]'],
    ['tel.11999999999', 'tel.[redacted-phone]'],
    ['AB12345678901 and ref_12345678901', 'AB[redacted-phone] and ref_[redacted-phone]'],
    ['whatsapp://send?phone=%2B5511999999999', 'whatsapp://send?phone=[redacted-phone]'],
    ['https://wa.me/55%2011%2099999-9999', 'https://wa.me/[redacted-phone]'],
    ['11 99999-9999 / 11 98888-7777', '[redacted-phone] / [redacted-phone]'],
    ['host 192.168.100.200', 'host [redacted-phone]'],
    ['host 10.0.100.200', 'host [redacted-phone]'],
    ['**(11)** 3333-4444', '**[redacted-phone]'],
    [
      '11999999999 3f2b8c1e-4567-4890-a123-426614174000',
      '[redacted-phone] 3f2b8c1e-4567-4890-a123-426614174000',
    ],
  ])('%s', (text, expected) => {
    expect(redactPii(text)).toBe(expected);
  });
});

describe('redactPii marks a CPF as an identifier', () => {
  it.each(['123.456.789-09', '123456789-09', '123.456.789 - 09', '123.456.789  -  09'])(
    '%s',
    (cpf) => {
      expect(redactPii(`cpf ${cpf} ok`)).toBe('cpf [redacted-id] ok');
    },
  );
});

describe('redactPii keeps numbers that are clearly not contact details', () => {
  it.each([
    'em 10 30000000 linhas',
    'em 10 100000000 linhas',
    'US$ 25 25000000',
    'ADR 63 20261222',
    '(2019)(2020)(2021)',
    '2024-01-15 10:30',
    'from 15/01/2024 - 20/02/2024',
    '2024 2025 2026',
    'react@19.2.0 and next@16.0.1',
    '100 000 000',
    'R$ 150 000 000',
    '3f2b8c1e-4567-4890-a123-426614174000',
    'CEP 01310-100',
    'CNPJ 12.345.678/0001-95',
    '22.14.0',
    'versions 19.2.0 20.11.1',
    'Chrome 159.0.8154.6',
    'pi is 3.14159265358979 here',
    'eight grouped digits 1234 56 78 stay',
    'card 1234567890123456',
    'there 2019 - 2024 (5 years)',
    'from 03/2019 - 05/2024',
    'R$ 15.000 - 25.000',
    "the '@vercel.analytics' package",
    '2019 \u2013 2024 (5 years)',
    'Lighthouse 95 / 100 / 100 / 100',
    'Lighthouse 100/100/100/100',
    'runs 22.14.0 / 20.11.1 / 18.20.4',
    'days 2026-05-01 / 2026-05-02',
    'status 400 / 401 / 429 / 503',
    'ports 3000 / 5173 / 6379 / 8080',
    'sizes 164.7 / 131.9 / 32.8 KB',
    'v1.2.3 (2026-05-01)',
    'ADR 63 (2026-12-22)',
    '12/22/2026 - 12/29/2026',
    '1_000_000_000 rows',
    'const MAX = 2_147_483_647;',
    'const TTL = 24 * 60 * 60 * 1000;',
    'frame 1920 * 1080 * 2',
    '20240101_120000_init.sql',
    'IMG_20240101-123456.jpg',
    '01/02/2019 - 12/31/2019',
    'commit 4f3a9c2b1d7e8f901234567890123456789012ab fixes it',
    'pages 1234 ---- 56789',
  ])('%s', (text) => {
    expect(redactPii(text)).toBe(text);
  });
});

describe('redactPii has known limits', () => {
  it.each([
    'does not join digits split by words: 11 then 99999 then 9999',
    'does not see an address spelled as jane (at) example.com',
    'does not see a quoted local part: "jane doe"@example.com',
    'does not see an address with space around the sign: jane @ example.com',
    'does not decode an entity: jane&#64;example.com',
    'does not see an address at an IP domain: jane@[10.0.0.1]',
    'keeps a local number under nine digits: 3333-4444',
    'does not join across a colon: 11: 3333-4444',
    'keeps short slash groups with a three digit start: 415 / 555 / 2671',
    'keeps nine digits that read as a round amount: 210 000 000',
    'keeps a landline that reads as a round count: 11 30000000',
    'keeps groups of three joined by underscores: 912_345_678',
  ])('%s', (text) => {
    expect(redactPii(text)).toBe(text);
  });

  it('redacts only the last name of a brace list: {jane,john}@example.com', () => {
    expect(redactPii('{jane,john}@example.com')).toBe('{jane,[redacted-email]');
  });
});
