import type { CopyFeedback, CopyFeedbackState } from './footer.schema';
import { SITE_LOCALE, type SiteLocale } from './site-locale';

type CopyFeedbackByState = Record<CopyFeedbackState, CopyFeedback>;

export const copyFeedbackEn: CopyFeedbackByState = {
  idle: { label: 'COPY', message: '' },
  success: { label: 'COPIED', message: 'Copied to clipboard.' },
  failure: { label: 'COPY FAILED', message: 'Copy failed. Select and copy the text manually.' },
  unavailable: {
    label: 'COPY UNAVAILABLE',
    message: 'Clipboard unavailable. Select and copy the text manually.',
  },
};

const copyFeedbackPt: CopyFeedbackByState = {
  idle: { label: 'COPIAR', message: '' },
  success: { label: 'COPIADO', message: 'Copiado para a área de transferência.' },
  failure: {
    label: 'FALHA AO COPIAR',
    message: 'Falha ao copiar. Selecione e copie o texto manualmente.',
  },
  unavailable: {
    label: 'CÓPIA INDISPONÍVEL',
    message: 'Área de transferência indisponível. Selecione e copie o texto manualmente.',
  },
};

export const copyFeedback: Record<SiteLocale, CopyFeedbackByState> = {
  [SITE_LOCALE.en]: copyFeedbackEn,
  [SITE_LOCALE.pt]: copyFeedbackPt,
};
