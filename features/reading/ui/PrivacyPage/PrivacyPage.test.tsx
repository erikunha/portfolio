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
        "Your question and the answer stay in the same database for 90 days. Before saving them, the site removes the passwords, tokens, keys, emails, phone numbers and ID numbers it recognizes, and then shortens long text. To get an answer, your question goes as you wrote it, through the Vercel AI Gateway, to Anthropic's model. So that a follow-up makes sense, the earlier questions and answers of the same conversation go there again with it, as stored. A conversation is what you see on the screen: clear, privacy forget or a new page starts another. Please leave personal data out of it.",
      ],
      [
        'Errors',
        'When a page breaks, your browser sends the error, the page address, the screen width, what your browser says about itself (name, version, system and device), the site version and your motion choice. These stay for 7 days. A summary with the error message may reach my email, and stays there until I delete it. When your browser blocks something on a page for safety, it reports it. The server log records the rule, the blocked host and the page path, and daily counts stay for 30 days.',
      ],
      [
        'Speed measurements',
        'The site keeps speed measurements of each visit for up to 28 days: how fast the page loads, responds and holds still, and the time of each step. With them go the page, the language, the measured element, whether it was a phone or a computer, the site version, how the page was opened, whether it was still loading and whether you made a click, a tap or a key press. Each measurement also carries a random number of its own, so that one sent again because it changed counts only once. That number links neither two measurements nor two visits. Nothing in them says who visited. Vercel, which hosts the site, also counts visits: the page, where you came from, your rough location, device, system and browser.',
      ],
      [
        'Your internet address (IP)',
        'It becomes a code before it is used to limit abuse. The site does not store the address, and the code is not kept with the text of your message or question. A counter that limits abuse keeps the code for up to 24 hours. For up to 60 seconds it also stays with a mark of the question and the number of the request, to stop repeats. If the site turns a question away before it reaches the assistant, the server log records the code.',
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
        `In the terminal on the home page, privacy lists the numbers of your latest requests and privacy forget --all deletes their questions and answers. It also deletes the contact messages among them and cancels one that still waits to be sent. A copy already in my inbox stays. To delete it, or to ask anything, write to ${EMAIL}. The numbers last until you close the tab. After that, write to me and say what you asked and when.`,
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
        'Sua pergunta e a resposta ficam 90 dias no mesmo banco. Antes de guardar, o site tira senhas, tokens, chaves, emails, telefones e números de documento que reconhece e depois corta textos longos. Para responder, a pergunta vai como você escreveu, pelo AI Gateway da Vercel, para o modelo da Anthropic. Para uma continuação fazer sentido, as perguntas e respostas anteriores da mesma conversa vão de novo com ela, como foram guardadas. A conversa é o que aparece na tela: clear, privacy forget ou uma página nova começam outra. Não escreva dados pessoais ali.',
      ],
      [
        'Erros',
        'Se uma página quebra, o navegador envia o erro, o endereço da página, a largura da tela, o que o navegador diz sobre si (nome, versão, sistema e aparelho), a versão do site e a escolha de animação. Isso fica 7 dias. Um resumo com a mensagem de erro pode chegar ao meu email e fica lá até eu apagar. Se o navegador bloqueia algo numa página por segurança, ele avisa. O registro do servidor anota a regra, o domínio bloqueado e o caminho da página, e as contagens por dia ficam 30 dias.',
      ],
      [
        'Medidas de velocidade',
        'O site guarda por até 28 dias medidas de velocidade de cada visita: quanto a página demora a carregar e a responder, quanto ela se mexe e o tempo de cada etapa. Junto vão a página, o idioma, o elemento medido, se era celular ou computador, a versão do site, como a página foi aberta, se ela ainda estava carregando e se houve um clique, um toque ou uma tecla. Cada medida também leva um número aleatório próprio, para que uma medida enviada de novo porque mudou conte uma só vez. Esse número não liga duas medidas nem duas visitas. Nada disso diz quem visitou. A Vercel, que hospeda o site, também conta visitas: a página, de onde você veio, a região aproximada, o aparelho, o sistema e o navegador.',
      ],
      [
        'Seu endereço de internet (IP)',
        'Vira um código antes de ser usado para limitar abuso. O site não guarda o endereço, e o código não fica com o texto da mensagem nem da pergunta. Um contador que limita abuso guarda o código por até 24 horas. Por até 60 segundos, ele também fica com uma marca da pergunta e o número do pedido, para barrar repetição. Se o site barra uma pergunta antes de ela chegar ao assistente, o registro do servidor anota o código.',
      ],
      [
        'No seu navegador',
        'Ficam a escolha de animação, a conversa aberta com o assistente, os números dos seus últimos 20 pedidos, a hora da última recarga por erro e se você abriu o link do canal. Você apaga tudo limpando os dados do site.',
      ],
      [
        'Quem recebe',
        'Vercel (hospedagem), Upstash (banco de dados), Resend (email) e Anthropic (modelo do assistente). Cada uma guarda os próprios registros pelo prazo dela. Não vendo nem passo seus dados a mais ninguém.',
      ],
      [
        'Como apagar',
        `No terminal da página inicial, privacy lista os números dos seus últimos pedidos e privacy forget --all apaga as perguntas e respostas deles. Apaga também as mensagens de contato entre eles e cancela a que ainda espera envio. A cópia que já chegou ao meu email continua lá. Para apagar essa cópia, ou para perguntar qualquer coisa, escreva para ${EMAIL}. Os números duram até você fechar a aba. Depois disso, escreva para mim e diga o que perguntou e quando.`,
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
