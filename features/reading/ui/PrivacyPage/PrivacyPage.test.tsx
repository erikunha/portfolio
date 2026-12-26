import { within } from '@testing-library/react';
import { renderToStaticMarkup } from 'react-dom/server';
import { beforeAll, describe, expect, it } from 'vitest';
import PrivacyRoute, { metadata } from '@/app/(en)/privacy/page';
import PtPrivacyRoute, { metadata as ptMetadata } from '@/app/(pt)/pt/privacy/page';
import { profile } from '@/content/profile';
import { HEADLINE_TITLE, HEADLINE_TITLE_PT } from '@/content/profile-title';
import { SITE_LOCALE } from '@/content/site-locale';
import { social } from '@/content/social';

const EMAIL = 'erikhenriquealvescunha@gmail.com';

const APPROVED = [
  {
    locale: SITE_LOCALE.en,
    Route: PrivacyRoute,
    metadata,
    path: '/privacy',
    title: `${profile.displayName} · Privacy · ${HEADLINE_TITLE}`,
    heading: 'Privacy',
    intro:
      'This site is mine, Erik Cunha. It has no accounts, no cookies and no ads. Here is what it keeps about you, and for how long.',
    sections: [
      [
        'Contact form',
        'Your name, email and message stay in the database (Upstash) for up to 90 days so I can reply. If you send the same message again, that period starts again. Resend delivers a copy to my email. That copy has no time limit: it stays in my inbox until I delete it.',
      ],
      [
        'Questions to the assistant',
        "Your question and the answer stay in the same database for 90 days. Before saving them, the site shortens long text and removes the emails, phone numbers and ID numbers it recognizes. To get an answer, your question goes as you wrote it, through the Vercel AI Gateway, to Anthropic's model. Please leave personal data out of it.",
      ],
      [
        'Errors',
        'When a page breaks, your browser sends the error, the page address, the screen width, the browser version, the site version and your motion choice. These stay for 7 days. A summary may reach my email.',
      ],
      [
        'Speed measurements',
        'The site keeps the load times of each visit for up to 28 days, with the page, the language, the measured element and whether it was a phone or a computer, and nothing that says who visited. Vercel, which hosts the site, also counts visits.',
      ],
      [
        'Your internet address (IP)',
        'It becomes a code before it is used to limit abuse. The site does not store the address, and the code is not kept with the text of your message or question. A counter that limits abuse keeps the code for up to 24 hours. For 60 seconds it also stays with a mark of the question, to stop repeats.',
      ],
      [
        'In your browser',
        'It holds your motion choice, the open conversation with the assistant, the numbers of your last 20 requests, the time of the last reload after an error and whether you followed the channel link. Clearing the site data removes all of it.',
      ],
      [
        'Who receives it',
        "Vercel (hosting), Upstash (database), Resend (email) and Anthropic (the assistant's model). Each keeps its own logs for its own period. I do not sell your data or pass it to anyone else.",
      ],
      [
        'How to delete it',
        `In the terminal on the home page, privacy lists the numbers of your latest requests and privacy forget --all deletes their questions and answers. To delete a contact message, or to ask anything, write to ${EMAIL}.`,
      ],
    ],
  },
  {
    locale: SITE_LOCALE.pt,
    Route: PtPrivacyRoute,
    metadata: ptMetadata,
    path: '/pt/privacy',
    title: `${profile.displayName} · Privacidade · ${HEADLINE_TITLE_PT}`,
    heading: 'Privacidade',
    intro:
      'Este site é meu, Erik Cunha. Não há conta, cookie nem anúncio. Aqui está o que ele guarda sobre você e por quanto tempo.',
    sections: [
      [
        'Formulário de contato',
        'Seu nome, seu email e sua mensagem ficam até 90 dias no banco de dados (Upstash), para eu poder responder. Se você enviar a mesma mensagem de novo, o prazo recomeça. A Resend entrega uma cópia no meu email. Essa cópia não tem prazo: fica na minha caixa de entrada até eu apagar.',
      ],
      [
        'Perguntas ao assistente',
        'Sua pergunta e a resposta ficam 90 dias no mesmo banco. Antes de guardar, o site corta textos longos e tira emails, telefones e números de documento que reconhece. Para responder, a pergunta vai como você escreveu, pelo AI Gateway da Vercel, para o modelo da Anthropic. Não escreva dados pessoais ali.',
      ],
      [
        'Erros',
        'Se uma página quebra, o navegador envia o erro, o endereço da página, a largura da tela, a versão do navegador, a versão do site e a escolha de animação. Isso fica 7 dias. Um resumo pode chegar ao meu email.',
      ],
      [
        'Medidas de velocidade',
        'O site guarda por até 28 dias o tempo de carregamento de cada visita, com a página, o idioma, o elemento medido e se era celular ou computador, sem dizer quem visitou. A Vercel, que hospeda o site, também conta visitas.',
      ],
      [
        'Seu endereço de internet (IP)',
        'Vira um código antes de ser usado para limitar abuso. O site não guarda o endereço, e o código não fica com o texto da mensagem nem da pergunta. Um contador que limita abuso guarda o código por até 24 horas. Por 60 segundos, ele também fica com uma marca da pergunta, para barrar repetição.',
      ],
      [
        'No seu navegador',
        'Ficam a escolha de animação, a conversa aberta com o assistente, os números dos seus últimos 20 pedidos, a hora da última recarga por erro e a marca de inscrição no canal. Você apaga tudo limpando os dados do site.',
      ],
      [
        'Quem recebe',
        'Vercel (hospedagem), Upstash (banco de dados), Resend (email) e Anthropic (modelo do assistente). Cada uma guarda os próprios registros pelo prazo dela. Não vendo nem passo seus dados a mais ninguém.',
      ],
      [
        'Como apagar',
        `No terminal da página inicial, privacy lista os números dos seus últimos pedidos e privacy forget --all apaga as perguntas e respostas deles. Para apagar uma mensagem de contato ou perguntar qualquer coisa, escreva para ${EMAIL}.`,
      ],
    ],
  },
] as const;

function hostOf(Route: () => React.ReactElement) {
  const host = document.createElement('div');
  host.innerHTML = renderToStaticMarkup(Route());
  return host;
}

describe.each(APPROVED)('the privacy page ($locale)', (page) => {
  const host = hostOf(page.Route);
  const main = within(within(host).getByRole('main'));

  beforeAll(() => {
    document.body.replaceChildren(host);
  });

  it('has one h1 and the approved introduction under it', () => {
    const headings = main.getAllByRole('heading', { level: 1 });
    expect(headings.map((node) => node.textContent)).toEqual([page.heading]);
    expect(headings[0]?.nextElementSibling?.textContent).toBe(page.intro);
  });

  it('shows every approved section, in order and word for word', () => {
    const shown = main
      .getAllByRole('heading', { level: 2 })
      .map((node) => [node.textContent, node.nextElementSibling?.textContent]);
    expect(shown).toEqual(page.sections);
  });

  it('labels each section with its own heading', () => {
    for (const [heading, text] of page.sections) {
      expect(main.getByRole('region', { name: heading }).textContent).toBe(`${heading}${text}`);
    }
  });

  it('sets the terminal commands as code', () => {
    expect(main.getAllByRole('code').map((node) => node.textContent)).toEqual([
      'privacy',
      'privacy forget --all',
    ]);
  });

  it('links the email address', () => {
    expect(main.getByRole('link', { name: EMAIL }).getAttribute('href')).toBe(`mailto:${EMAIL}`);
  });

  it('names its own canonical address and both languages', () => {
    expect(page.metadata.alternates?.canonical).toBe(`${social.site}${page.path}`);
    expect(page.metadata.alternates?.languages).toMatchObject({
      'pt-BR': `${social.site}/pt/privacy`,
      'en-US': `${social.site}/privacy`,
    });
    expect(page.metadata.title).toBe(page.title);
    expect(page.metadata.description).toBe(page.intro);
  });
});
