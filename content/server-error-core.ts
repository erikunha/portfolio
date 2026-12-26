import type { ErrorsContent } from './errors.schema';
import { localizedPath, SITE_LOCALE, type SiteLocale } from './site-locale';

export type ServerErrorCore = Pick<
  ErrorsContent['serverError'],
  'code' | 'metaTitle' | 'message' | 'retryLabel' | 'home' | 'refLabel'
>;

export const EMAIL_LABEL = 'email';

const serverErrorCoreFor = (locale: SiteLocale): ServerErrorCore => {
  const pt = locale === SITE_LOCALE.pt;
  return {
    code: '500',
    metaTitle: '500 · erikunha.dev',
    message: pt
      ? 'Algo quebrou do nosso lado. Tente de novo em um minuto.'
      : 'Something broke on our side. Try again in a minute.',
    retryLabel: pt ? 'TENTAR DE NOVO' : 'TRY AGAIN',
    refLabel: 'ref',
    home: { label: pt ? 'IR PARA O INÍCIO' : 'GO HOME', href: localizedPath(locale, '/') },
  };
};

export const serverErrorCore: Record<SiteLocale, ServerErrorCore> = {
  [SITE_LOCALE.en]: serverErrorCoreFor(SITE_LOCALE.en),
  [SITE_LOCALE.pt]: serverErrorCoreFor(SITE_LOCALE.pt),
};
