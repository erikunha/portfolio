import { DmesgLineSchema } from './schemas';
import { SITE_LOCALE, type SiteLocale } from './site-locale';

export const dmesgStatus = { ok: 'OK' } as const;

const dmesgLinesFor = (locale: SiteLocale) => {
  const pt = locale === SITE_LOCALE.pt;
  const stopping = pt ? 'systemd: parando ' : 'systemd: stopping ';
  const reached = pt ? 'systemd: alvo alcançado: ' : 'systemd: reached target ';
  return DmesgLineSchema.array().parse([
    {
      off: 0.349,
      prefix: pt ? 'init: mudando para o runlevel 0' : 'init: switching runlevel to 0',
      ok: false,
    },
    { off: 0.49, prefix: stopping, bold: 'matrix_rain.daemon', ok: true },
    { off: 0.561, prefix: stopping, bold: 'crt_flicker.service', ok: true },
    {
      off: 0.636,
      prefix: pt ? 'kernel: tcp: fechando ' : 'kernel: tcp: closing ',
      bold: '3',
      suffix: pt ? ' conexões' : ' connections',
      ok: true,
    },
    { off: 0.749, prefix: reached, bold: pt ? 'Desligamento' : 'Shutdown', suffix: '.', ok: false },
    { off: 0.85, prefix: reached, bold: pt ? 'Etapa final' : 'Final Step', suffix: '.', ok: false },
    { off: 0.949, prefix: 'kernel: ', bold: pt ? 'Desligando.' : 'Power down.', ok: false },
  ]);
};

export const localizedDmesgLines: Record<SiteLocale, ReturnType<typeof dmesgLinesFor>> = {
  [SITE_LOCALE.en]: dmesgLinesFor(SITE_LOCALE.en),
  [SITE_LOCALE.pt]: dmesgLinesFor(SITE_LOCALE.pt),
};
