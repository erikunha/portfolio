import { describe, expect, it } from 'vitest';

type Sentences = { caught: string[]; allowed: string[] };

const client = ['Can', 'on'].join('');
const imaging = ['imag', 'ing'].join('');
const setting = ['hos', 'pital'].join('');
const settingStem = ['hos', 'pita'].join('');

const CASES: Record<string, Sentences> = {
  'client name': {
    caught: [
      `the ${client} engagement`,
      `${client.toUpperCase()}_MEDICAL`,
      `${client.toLowerCase()}-medical`,
      `o projeto na ${client}`,
      'a contract worth ¥1',
    ],
    allowed: ['a canonical URL', 'uma URL canonical'],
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
  'healthcare client claim': {
    caught: [
      'a healthcare technology company',
      'a healthcare business',
      'a healthcare provider',
      'a healthcare client',
      'a healthcare sector',
      'a healthcare organization',
      'provedora de saúde',
      'companhia de saúde',
      'fornecedor de saúde',
      'a healthcare company',
      'two healthcare companies',
      'a health care company',
      'a health-tech firm',
      'healthcare clients',
      'healthcare sectors',
      'a healthcare vertical',
      'healthcare verticals',
      'a healthcare engagement',
      'healthcare engagements',
      'healthcare providers',
      'healthcare businesses',
      'healthcare organizations',
      'healthcare firms',
      'empresa de saúde',
      'empresas  de  saude',
      'cliente da saúde',
      'clientes do health tech',
      'setor de health care',
      'setores de saúde',
      'provedoras de saúde',
      'organização de saúde',
      'organizacao de saude',
      'organizações de saúde',
      'negocio de saúde',
      'negócios de saúde',
      'fornecedores de healthtech',
      'companhias de saúde',
    ],
    allowed: [
      'healthcare and EdTech',
      'health tech. The client kept the platform',
      'health tech\nclient work',
      '<b>healthcare</b> company',
      'healthcare appears in the list of published domains, and the company is unnamed',
      'the healthcare companions app',
      'empresa de pagamentos e saúde',
      'saúde e EdTech',
    ],
  },
  'client kind hint': {
    caught: [
      setting.toUpperCase(),
      `medical ${imaging}`,
      `medical  ${imaging}`,
      `medical-${imaging}`,
      'medical images',
      'medical image',
      ['imaging', 'médicos'].join(' '),
      ['imagem', 'medica'].join(' '),
      ['imagens  ', 'médicas'].join(''),
      `a ${setting} platform`,
      `two ${setting}s`,
      `${settingStem}is`,
      `ambiente ${settingStem}lar`,
      `equipamentos ${settingStem}lares`,
    ],
    allowed: [
      'medical leave',
      'a medical imagination',
      'imagem do produto',
      `the ${setting}ity industry`,
      `o${setting}`,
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

const verdictsOf = async () => {
  const { RETIRED_CLAIMS } = await import('./retired-claims');
  const catches = (name: string, sentence: string): boolean | undefined =>
    RETIRED_CLAIMS.find((claim) => claim.name === name)?.pattern.test(sentence);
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
  it('catch each retired sentence, let the true ones through and each say why', async () => {
    expect(await verdictsOf()).toEqual({
      names: Object.keys(CASES).sort(),
      withoutReason: [],
      missed: [],
      wronglyCaught: [],
    });
  });
});
