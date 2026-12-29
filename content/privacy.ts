import { type PrivacyContent, PrivacyContentSchema } from './privacy.schema';
import { profile, profilePresentation } from './profile';
import { ShellCommand } from './shell-ui';
import { SITE_LOCALE, type SiteLocale } from './site-locale';
import { EMAIL_ADDRESS } from './social-urls';

const RETENTION_DAYS = {
  contactMessage: 90,
  assistantLog: 90,
  errorReport: 7,
  blockedReportCount: 30,
  speedRecord: 28,
} as const;

const TITLE_SEPARATOR = ' · ';
const LIST_COMMAND = ShellCommand.Privacy;
const FORGET_ALL_COMMAND = `${ShellCommand.Privacy} forget --all`;

const headingFor: Record<SiteLocale, string> = {
  [SITE_LOCALE.en]: 'Privacy',
  [SITE_LOCALE.pt]: 'Privacidade',
};

const introFor: Record<SiteLocale, string> = {
  [SITE_LOCALE.en]:
    'This site is mine, Erik Cunha. It has no accounts, no cookies and no ads. Here is what it keeps about you, and for how long.',
  [SITE_LOCALE.pt]:
    'Este site é meu, Erik Cunha. Não há conta, cookie nem anúncio. Aqui está o que ele guarda sobre você e por quanto tempo.',
};

const sectionsFor: Record<SiteLocale, PrivacyContent['sections']> = {
  [SITE_LOCALE.en]: [
    {
      id: 'contact',
      heading: 'Contact form',
      body: [
        `Your name, email and message stay in the database (Upstash) for up to ${RETENTION_DAYS.contactMessage} days so I can reply. If you send the same message again, that period starts again. Resend delivers a copy to my email. That copy has no time limit: it stays in my inbox until I delete it.`,
      ],
    },
    {
      id: 'assistant',
      heading: 'Questions to the assistant',
      body: [
        `Your question and the answer stay in the same database for ${RETENTION_DAYS.assistantLog} days. Before saving them, the site removes the passwords, tokens, keys, emails, phone numbers and ID numbers it recognizes, and then shortens long text. To get an answer, your question goes as you wrote it, through the Vercel AI Gateway, to Anthropic's model. So that a follow-up makes sense, the earlier questions and answers of the same conversation go there again with it, as stored. A conversation is what you see on the screen: clear, privacy forget or a new page starts another. Please leave personal data out of it.`,
      ],
    },
    {
      id: 'errors',
      heading: 'Errors',
      body: [
        `When a page breaks, your browser sends the error, the page address, the screen width, what your browser says about itself (name, version, system and device), the site version and your motion choice. These stay for ${RETENTION_DAYS.errorReport} days. A summary with the error message may reach my email, and stays there until I delete it. When your browser blocks something on a page for safety, it reports it. The server log records the rule, the blocked host and the page path, and daily counts stay for ${RETENTION_DAYS.blockedReportCount} days.`,
      ],
    },
    {
      id: 'speed',
      heading: 'Speed measurements',
      body: [
        `The site keeps speed measurements of each visit for up to ${RETENTION_DAYS.speedRecord} days: how fast the page loads, responds and holds still, and the time of each step. With them go the page, the language, the measured element, whether it was a phone or a computer, the site version, how the page was opened, whether it was still loading and whether you made a click, a tap or a key press. Each measurement also carries a random number of its own, so that one sent again because it changed counts only once. That number links neither two measurements nor two visits. Nothing in them says who visited. Vercel, which hosts the site, also counts visits: the page, where you came from, your rough location, device, system and browser.`,
      ],
    },
    {
      id: 'ip',
      heading: 'Your internet address (IP)',
      body: [
        'It becomes a code before it is used to limit abuse. The site does not store the address, and the code is not kept with the text of your message or question. A counter that limits abuse keeps the code for up to 24 hours. For up to 60 seconds it also stays with a mark of the question and the number of the request, to stop repeats. If the site turns a question away before it reaches the assistant, the server log records the code.',
      ],
    },
    {
      id: 'browser',
      heading: 'In your browser',
      body: [
        'It holds your motion choice, the open conversation with the assistant, the numbers of your last 20 requests, the time of the last reload after an error and whether you followed the channel link. Clearing the site data removes all of it.',
      ],
    },
    {
      id: 'recipients',
      heading: 'Who receives it',
      body: [
        "Vercel (hosting), Upstash (database), Resend (email) and Anthropic (the assistant's model). Each keeps its own logs for its own period. I do not sell your data or pass it to anyone else.",
      ],
    },
    {
      id: 'deletion',
      heading: 'How to delete it',
      body: [
        'In the terminal on the home page, ',
        { code: LIST_COMMAND },
        ' lists the numbers of your latest requests and ',
        { code: FORGET_ALL_COMMAND },
        ' deletes their questions and answers. It also deletes the contact messages among them and cancels one that still waits to be sent. A copy already in my inbox stays. To delete it, or to ask anything, write to ',
        { email: EMAIL_ADDRESS },
        '. The numbers last until you close the tab. After that, write to me and say what you asked and when.',
      ],
    },
  ],
  [SITE_LOCALE.pt]: [
    {
      id: 'contact',
      heading: 'Formulário de contato',
      body: [
        `Seu nome, seu email e sua mensagem ficam até ${RETENTION_DAYS.contactMessage} dias no banco de dados (Upstash), para eu poder responder. Se você enviar a mesma mensagem de novo, o prazo recomeça. A Resend entrega uma cópia no meu email. Essa cópia não tem prazo: fica na minha caixa de entrada até eu apagar.`,
      ],
    },
    {
      id: 'assistant',
      heading: 'Perguntas ao assistente',
      body: [
        `Sua pergunta e a resposta ficam ${RETENTION_DAYS.assistantLog} dias no mesmo banco. Antes de guardar, o site tira senhas, tokens, chaves, emails, telefones e números de documento que reconhece e depois corta textos longos. Para responder, a pergunta vai como você escreveu, pelo AI Gateway da Vercel, para o modelo da Anthropic. Para uma continuação fazer sentido, as perguntas e respostas anteriores da mesma conversa vão de novo com ela, como foram guardadas. A conversa é o que aparece na tela: clear, privacy forget ou uma página nova começam outra. Não escreva dados pessoais ali.`,
      ],
    },
    {
      id: 'errors',
      heading: 'Erros',
      body: [
        `Se uma página quebra, o navegador envia o erro, o endereço da página, a largura da tela, o que o navegador diz sobre si (nome, versão, sistema e aparelho), a versão do site e a escolha de animação. Isso fica ${RETENTION_DAYS.errorReport} dias. Um resumo com a mensagem de erro pode chegar ao meu email e fica lá até eu apagar. Se o navegador bloqueia algo numa página por segurança, ele avisa. O registro do servidor anota a regra, o domínio bloqueado e o caminho da página, e as contagens por dia ficam ${RETENTION_DAYS.blockedReportCount} dias.`,
      ],
    },
    {
      id: 'speed',
      heading: 'Medidas de velocidade',
      body: [
        `O site guarda por até ${RETENTION_DAYS.speedRecord} dias medidas de velocidade de cada visita: quanto a página demora a carregar e a responder, quanto ela se mexe e o tempo de cada etapa. Junto vão a página, o idioma, o elemento medido, se era celular ou computador, a versão do site, como a página foi aberta, se ela ainda estava carregando e se houve um clique, um toque ou uma tecla. Cada medida também leva um número aleatório próprio, para que uma medida enviada de novo porque mudou conte uma só vez. Esse número não liga duas medidas nem duas visitas. Nada disso diz quem visitou. A Vercel, que hospeda o site, também conta visitas: a página, de onde você veio, a região aproximada, o aparelho, o sistema e o navegador.`,
      ],
    },
    {
      id: 'ip',
      heading: 'Seu endereço de internet (IP)',
      body: [
        'Vira um código antes de ser usado para limitar abuso. O site não guarda o endereço, e o código não fica com o texto da mensagem nem da pergunta. Um contador que limita abuso guarda o código por até 24 horas. Por até 60 segundos, ele também fica com uma marca da pergunta e o número do pedido, para barrar repetição. Se o site barra uma pergunta antes de ela chegar ao assistente, o registro do servidor anota o código.',
      ],
    },
    {
      id: 'browser',
      heading: 'No seu navegador',
      body: [
        'Ficam a escolha de animação, a conversa aberta com o assistente, os números dos seus últimos 20 pedidos, a hora da última recarga por erro e se você abriu o link do canal. Você apaga tudo limpando os dados do site.',
      ],
    },
    {
      id: 'recipients',
      heading: 'Quem recebe',
      body: [
        'Vercel (hospedagem), Upstash (banco de dados), Resend (email) e Anthropic (modelo do assistente). Cada uma guarda os próprios registros pelo prazo dela. Não vendo nem passo seus dados a mais ninguém.',
      ],
    },
    {
      id: 'deletion',
      heading: 'Como apagar',
      body: [
        'No terminal da página inicial, ',
        { code: LIST_COMMAND },
        ' lista os números dos seus últimos pedidos e ',
        { code: FORGET_ALL_COMMAND },
        ' apaga as perguntas e respostas deles. Apaga também as mensagens de contato entre eles e cancela a que ainda espera envio. A cópia que já chegou ao meu email continua lá. Para apagar essa cópia, ou para perguntar qualquer coisa, escreva para ',
        { email: EMAIL_ADDRESS },
        '. Os números duram até você fechar a aba. Depois disso, escreva para mim e diga o que perguntou e quando.',
      ],
    },
  ],
};

const privacyContentFor = (locale: SiteLocale): PrivacyContent =>
  PrivacyContentSchema.parse({
    title: [profile.displayName, headingFor[locale], profilePresentation[locale].headline].join(
      TITLE_SEPARATOR,
    ),
    description: introFor[locale],
    heading: headingFor[locale],
    intro: introFor[locale],
    sections: sectionsFor[locale],
  });

export const privacyContent: Record<SiteLocale, PrivacyContent> = {
  [SITE_LOCALE.en]: privacyContentFor(SITE_LOCALE.en),
  [SITE_LOCALE.pt]: privacyContentFor(SITE_LOCALE.pt),
};
