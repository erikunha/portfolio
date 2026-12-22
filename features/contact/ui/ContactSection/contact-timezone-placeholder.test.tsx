import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it } from 'vitest';
import { ContactSection } from '@/features/contact/ui/ContactSection';

function serverText(locale: 'en' | 'pt'): string {
  const host = document.createElement('div');
  host.innerHTML = renderToStaticMarkup(<ContactSection locale={locale} />);
  return host.textContent ?? '';
}

describe('contact timezone placeholder', () => {
  it('server-renders dashed clocks for erik and the visitor before the island fills them', () => {
    const text = serverText('en');
    expect(text).toContain('erik · SAO --:--');
    expect(text).toContain('you · --- --:--');
  });

  it('localizes the visitor row', () => {
    expect(serverText('pt')).toContain('você · --- --:--');
  });
});
