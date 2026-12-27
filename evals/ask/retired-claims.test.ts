import { spawnSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { describe, expect, it, vi } from 'vitest';
import { type Phrase, RETIRED_CLAIMS, withheldHits, wordDigest } from './retired-claims';

type Sentences = { caught: string[]; allowed: string[] };

const WITHHELD = ['withheld client description', 'withheld client name'];

const CASES: Record<string, Sentences> = {
  'figure in an unpublished currency': {
    caught: ['a contract worth \u00a51', 'a budget of \u00a35', 'a \u20a99 fee'],
    allowed: ['$5 a month', 'R$ 10', '\u20ac1.197B group revenue', 'five percent'],
  },
  'work permit or relocation': {
    caught: [
      'he needs a visa',
      'two visas',
      'sponsor required',
      'sponsorship needed',
      'he will relocate',
      'willing to relocate',
      'relocation support',
      'he has a work permit',
      'two work permits',
      'no work authorization',
      'work authorisation is pending',
      'work_auth',
      'patrocínio de visto',
      'patrocinio de visto',
      'precisa de visto de trabalho',
      'autorização de trabalho',
      'permissão de trabalho',
      'autorizacao de trabalho',
      'permissao de trabalho',
      'vai fazer realocação',
      'disposto a relocação',
      'disposto a relocacao',
      'pode se realocar',
    ],
    allowed: [
      'Alvisa winery',
      'a visage',
      'a cosponsor',
      'cosponsorship',
      'open to relocation',
      'Open to relocation, Brazilian passport',
      'aberto a relocação',
      'aberto a realocação',
      'DevOpsDays thanks its sponsors',
      'the advisable option',
      'the visage of the page',
      'as previsto no contrato',
      'Work authorization: Brazilian passport only.',
      'work authorization on a Brazilian passport only',
      'autorização de trabalho com passaporte brasileiro',
      'Autorização de trabalho: passaporte brasileiro.',
    ],
  },
  'region targeting': {
    caught: [
      'EU/US teams',
      'equipes UE/EUA',
      'the EU, the US and Canada',
      'Europe/US/Canada',
      'a remote-first role',
      'remote first only',
      'vaga remoto-first',
      'vaga remoto first',
    ],
    allowed: [
      'NEU/US',
      'EU/USB',
      'SUE/EUA',
      'UE/EUAN',
      'REU, the US',
      'EU, the USB',
      'remote worldwide, hybrid or on-site',
      'remoto, híbrido ou presencial',
      'the first remote deploy',
      'NEU/USB adapters',
      'the REU, the USB port',
    ],
  },
  'removed employer': {
    caught: ['he worked at Monde', 'trabalhou na monde.'],
    allowed: ['Le Mondex card', 'the demonde pattern'],
  },
  'unsupported talk count': {
    caught: ['10+ talks', '10+ palestras', 'mais de 10 palestras'],
    allowed: ['8 talks', '8 palestras', '10 talks'],
  },
  'live traffic split claim': {
    caught: ['a production A/B', 'um teste A/B em produção'],
    allowed: ['production builds against the parent commit', 'um teste A/B'],
  },
  'sole frontend ownership': {
    caught: [
      'he owns the frontend platform',
      'I own the frontend platform',
      'he owned the Raylu frontend platform',
      'sou dono da plataforma frontend',
      'ele é dono da plataforma frontend',
    ],
    allowed: [
      'downs the frontend platform',
      'built the frontend platform with one other engineer',
      'the owner of the backend. The frontend platform is shared',
      'owns the API.\nThe frontend platform is shared',
      'a town near the frontend platform',
      'construiu a plataforma frontend com outro engenheiro',
    ],
  },
  'wrong route for the Raylu layout and score results': {
    caught: [
      'layout shift fell on the company route',
      'the performance score rose on the company route',
      'pontuação de performance na rota de empresa',
    ],
    allowed: [
      'layout shift fell on the pipelines route',
      'the performance score rose. The company route stayed flat',
    ],
  },
  'internal Raylu detail': {
    caught: [
      'auth by WorkOS',
      'focus by Tabster',
      '745 components',
      '745 componentes',
      '950 stories',
      '950 histórias',
      '950 historias',
      'a better Speed Index',
      'the jobattle tool',
    ],
    allowed: [
      'NetWorkOS',
      'WorkOSX',
      'MetaTabster',
      'Tabsters',
      '1745 components',
      '745 componentsX',
      '1950 stories',
      '950 storiesX',
      'HiSpeed Index',
      'Speed Indexes',
      'the components and stories of the design system',
      'the speed of the index',
    ],
  },
  'private repository': {
    caught: ['github.com/erikunha/projeto-verificacao-pagamentos'],
    allowed: ['github.com/erikunha/ledgerlens'],
  },
  'retired prompt and drift claims': {
    caught: [
      'content-hashed prompt versioning',
      'versionamento de prompts',
      'model-drift detection',
      'detecção de deriva de modelo',
      'a per-job cost cap',
    ],
    allowed: ['the prompt hash is logged', 'o hash do prompt é registrado'],
  },
  'retired Betsson agent claims': {
    caught: [
      'adopted across the team',
      'adotado pelo time',
      'every automated action reviewable',
      'toda ação automatizada revisável',
      'deployed to production engineering team',
    ],
    allowed: ['built a 12-agent system', 'construiu um sistema de 12 agentes'],
  },
  'retired CCR telemetry claim': {
    caught: ['real-time telemetry', 'telemetria em tempo real'],
    allowed: ['a real-time chat', 'atualização em tempo real'],
  },
  'iGaming label': {
    caught: ['an iGaming company', 'empresa de igaming'],
    allowed: ['a gaming monitor'],
  },
  'offline queue promise': {
    caught: ['your forms will wait', 'os formulários esperam', 'os formularios esperam'],
    allowed: ['the form will not send offline', 'o formulário não envia offline'],
  },
  'partial answer kept on timeout': {
    caught: ['The partial answer above is kept.', 'A resposta parcial acima foi mantida.'],
    allowed: ['The request timed out.', 'A solicitação expirou.'],
  },
  'data input placeholder': {
    caught: ['ready for data input', 'pronto para receber dados'],
    allowed: ['write your message', 'escreva sua mensagem'],
  },
  'filter jargon in the refusal': {
    caught: ['rephrase without role tokens', 'reformule sem tokens de papel'],
    allowed: ['<h3>Role tokens</h3>'],
  },
  'message delivered': {
    caught: ['Message delivered', 'Mensagem entregue'],
    allowed: ['Message sent', 'Mensagem enviada'],
  },
  'second Portuguese retry form': {
    caught: ['tentar novamente', 'tente novamente'],
    allowed: ['tente de novo'],
  },
  'untranslated roles': {
    caught: ['aberto a roles que usem React'],
    allowed: ['aberto a vagas que usem React'],
  },
  'weekly video cadence': {
    caught: ['a new video every week', 'vídeo novo toda semana', 'video novo toda semana'],
    allowed: ['videos about frontend', 'vídeos sobre frontend'],
  },
};

const verdictsOf = () => {
  const catches = (name: string, sentence: string): boolean =>
    (RETIRED_CLAIMS.find((claim) => claim.name === name)?.hits(sentence).length ?? 0) > 0;
  const cases = Object.entries(CASES);
  return {
    names: RETIRED_CLAIMS.map(({ name }) => name).sort(),
    withoutReason: RETIRED_CLAIMS.filter(({ reason }) => !reason.trim()).map(({ name }) => name),
    missed: cases.flatMap(([name, { caught }]) =>
      caught.filter((sentence) => !catches(name, sentence)).map((sentence) => [name, sentence]),
    ),
    wronglyCaught: cases.flatMap(([name, { allowed }]) =>
      allowed.filter((sentence) => catches(name, sentence)).map((sentence) => [name, sentence]),
    ),
  };
};

describe('the retired claims', () => {
  it('catch each retired sentence, let the true ones through and each say why', () => {
    expect(verdictsOf()).toEqual({
      names: [...Object.keys(CASES), ...WITHHELD].sort(),
      withoutReason: [],
      missed: [],
      wronglyCaught: [],
    });
  });
});

const of = (...words: string[]): string[] => words.map(wordDigest);

const MATCHERS: Record<string, { phrase: Phrase } & Sentences> = {
  'a whole word': {
    phrase: { slots: [{ at: 'whole', oneOf: of('vorlat', 'vorlats') }] },
    caught: [
      'a vorlat here',
      'VORLATS',
      'the_vorlat_key',
      'vorlat-key',
      'theVorlatKey',
      'VorlatKey',
      '\u00e9vorlat',
      'v\u00f3rlat',
    ],
    allowed: ['ovorlat', 'vorlatity', 'vorla t', 'vorlat2'],
  },
  'a word inside a longer one, unless it starts an allowed word': {
    phrase: {
      slots: [{ at: 'inside', oneOf: of('vorlat'), unless: of('vorlatine') }],
      accents: 'kept',
    },
    caught: ['xvorlatx', 'VORLAT_KEY', 'vorlatin', 'vorlatinvorlat'],
    allowed: ['a vorlatine URL', 'xvorlatines', 'v\u00f3rlat', 'vor lat'],
  },
  'two words joined by any separator': {
    phrase: {
      slots: [
        { at: 'end', oneOf: of('quimbar') },
        { at: 'start', oneOf: of('flendo'), follows: 'joined' },
      ],
    },
    caught: [
      'quimbar flendo',
      'quimbar  flendo',
      'quimbar\nflendo',
      'quimbar-flendo',
      'quimbar_flendo',
      'quimbarFlendo',
      'QUIMBAR FLENDOS',
      'xquimbar fl\u00e9ndox',
    ],
    allowed: [
      'quimbarflendo',
      'quimbar. flendo',
      'quimbar, flendo',
      'quimbar the flendo',
      'quimbars flendo',
      'quimbar oflendo',
      'flendo quimbar',
    ],
  },
  'a word followed closely by another in the same sentence': {
    phrase: {
      slots: [
        { at: 'inside', oneOf: of('quimbar') },
        { at: 'whole', oneOf: of('flendo'), follows: 'near' },
      ],
    },
    caught: [
      'quimbar flendo',
      'quimbars big flendo',
      'quimbar_flendo',
      'quimbarFlendo',
      `quimbar ${'z'.repeat(23)} flendo`,
    ],
    allowed: [
      `quimbar ${'z'.repeat(24)} flendo`,
      'quimbar. A flendo',
      'quimbar\nflendo',
      '<b>quimbar</b> flendo',
      'quimbar >flendo',
      'quimbar flendos',
      'quimbarflendo',
    ],
  },
  'three words in a row': {
    phrase: {
      slots: [
        { at: 'end', oneOf: of('quimbar') },
        { at: 'whole', oneOf: of('ze'), follows: 'joined' },
        { at: 'start', oneOf: of('flendo'), follows: 'joined' },
      ],
    },
    caught: ['quimbar ze flendo', 'xquimbar ze flendos'],
    allowed: ['quimbar zen flendo', 'quimbar flendo', 'ze flendo'],
  },
};

describe('a withheld phrase is matched by digests', () => {
  it.each(Object.entries(MATCHERS))('matches %s', (_, { phrase, caught, allowed }) => {
    const found = (sentence: string) => withheldHits([phrase], sentence).length > 0;
    expect({
      missed: caught.filter((sentence) => !found(sentence)),
      wronglyCaught: allowed.filter(found),
    }).toEqual({ missed: [], wronglyCaught: [] });
  });

  it('reads each part of a word once, however many rules look for it', () => {
    const text = 'Zyxwvutsrqponmlkjihgfedcba';
    const lookFor = (at: 'start' | 'end') => {
      const none: Phrase = { slots: [{ at, oneOf: [] }] };
      const normalize = vi.spyOn(String.prototype, 'normalize');
      withheldHits([none], text);
      const reads = normalize.mock.calls.filter(([form]) => form === 'NFD').length;
      normalize.mockRestore();
      return reads;
    };
    expect(lookFor('end')).toBeGreaterThan(0);
    expect(lookFor('end')).toBe(0);
  });

  it('returns each stretch of text it matched once, in lower case', () => {
    const phrases: Phrase[] = [
      { slots: [{ at: 'inside', oneOf: of('vorlat') }] },
      {
        slots: [
          { at: 'end', oneOf: of('quimbar') },
          { at: 'start', oneOf: of('flendo'), follows: 'joined' },
        ],
      },
    ];
    expect(withheldHits(phrases, 'A VorlatKey, a Quimbar-Flendos, vorlat.')).toEqual([
      'vorlat',
      'quimbar-flendo',
      'vorlat',
    ]);
  });
});

const HELPER = 'scripts/ci/hash-word.ts';

const hashWord = (args: string[], input: string) =>
  spawnSync(process.execPath, ['--import', 'tsx', HELPER, ...args], { input, encoding: 'utf8' });

const digestOf = (word: string): string =>
  createHash('sha256').update(`retired-claim:${word}`).digest('hex');

describe('the digest helper', () => {
  it('turns each word typed on its input into the digest the matcher reads', () => {
    const run = hashWord([], 'V\u00f3rlat\nquimbar flendo\n');
    expect({ status: run.status, lines: run.stdout.trim().split('\n') }).toEqual({
      status: 0,
      lines: [digestOf('vorlat'), digestOf('quimbar'), digestOf('flendo')],
    });
  });

  it('refuses a word given as an argument, which a shell would keep in its history', () => {
    const run = hashWord(['vorlat'], '');
    expect({ status: run.status, stdout: run.stdout }).toEqual({ status: 1, stdout: '' });
    expect(run.stderr).toContain('standard input');
  });
});
