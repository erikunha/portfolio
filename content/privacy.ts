import { type PrivacyContent, PrivacyContentSchema } from './privacy.schema';
import { profile, profilePresentation } from './profile';
import { ShellCommand } from './shell-ui';
import { SITE_LOCALE, type SiteLocale } from './site-locale';
import { EMAIL_ADDRESS } from './social-urls';

const RETENTION_DAYS = {
  contactMessage: 90,
  assistantLog: 90,
  errorReport: 7,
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
        `Your question and the answer stay in the same database for ${RETENTION_DAYS.assistantLog} days. Before saving them, the site shortens long text and removes the emails, phone numbers and ID numbers it recognizes. To get an answer, your question goes as you wrote it, through the Vercel AI Gateway, to Anthropic's model. Please leave personal data out of it.`,
      ],
    },
    {
      id: 'errors',
      heading: 'Errors',
      body: [
        `When a page breaks, your browser sends the error, the page address, the screen width, the browser version, the site version and your motion choice. These stay for ${RETENTION_DAYS.errorReport} days. A summary may reach my email.`,
      ],
    },
    {
      id: 'speed',
      heading: 'Speed measurements',
      body: [
        `The site keeps the load times of each visit for up to ${RETENTION_DAYS.speedRecord} days, with the page, the language, the measured element and whether it was a phone or a computer, and nothing that says who visited. Vercel, which hosts the site, also counts visits.`,
      ],
    },
    {
      id: 'ip',
      heading: 'Your internet address (IP)',
      body: [
        'It becomes a code before it is used to limit abuse. The site does not store the address, and the code is not kept with the text of your message or question. A counter that limits abuse keeps the code for up to 24 hours. For 60 seconds it also stays with a mark of the question, to stop repeats.',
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
        ' deletes their questions and answers. To delete a contact message, or to ask anything, write to ',
        { email: EMAIL_ADDRESS },
        '.',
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
        `Sua pergunta e a resposta ficam ${RETENTION_DAYS.assistantLog} dias no mesmo banco. Antes de guardar, o site corta textos longos e tira emails, telefones e números de documento que reconhece. Para responder, a pergunta vai como você escreveu, pelo AI Gateway da Vercel, para o modelo da Anthropic. Não escreva dados pessoais ali.`,
      ],
    },
    {
      id: 'errors',
      heading: 'Erros',
      body: [
        `Se uma página quebra, o navegador envia o erro, o endereço da página, a largura da tela, a versão do navegador, a versão do site e a escolha de animação. Isso fica ${RETENTION_DAYS.errorReport} dias. Um resumo pode chegar ao meu email.`,
      ],
    },
    {
      id: 'speed',
      heading: 'Medidas de velocidade',
      body: [
        `O site guarda por até ${RETENTION_DAYS.speedRecord} dias o tempo de carregamento de cada visita, com a página, o idioma, o elemento medido e se era celular ou computador, sem dizer quem visitou. A Vercel, que hospeda o site, também conta visitas.`,
      ],
    },
    {
      id: 'ip',
      heading: 'Seu endereço de internet (IP)',
      body: [
        'Vira um código antes de ser usado para limitar abuso. O site não guarda o endereço, e o código não fica com o texto da mensagem nem da pergunta. Um contador que limita abuso guarda o código por até 24 horas. Por 60 segundos, ele também fica com uma marca da pergunta, para barrar repetição.',
      ],
    },
    {
      id: 'browser',
      heading: 'No seu navegador',
      body: [
        'Ficam a escolha de animação, a conversa aberta com o assistente, os números dos seus últimos 20 pedidos, a hora da última recarga por erro e a marca de inscrição no canal. Você apaga tudo limpando os dados do site.',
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
        ' apaga as perguntas e respostas deles. Para apagar uma mensagem de contato ou perguntar qualquer coisa, escreva para ',
        { email: EMAIL_ADDRESS },
        '.',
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
