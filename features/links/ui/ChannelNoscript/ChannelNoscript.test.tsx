import { within } from '@testing-library/react';
import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it } from 'vitest';
import { SITE_LOCALE } from '@/content/site-locale';
import { CHANNEL_URL } from '@/features/links/server/feed';
import { ChannelNoscript } from './ChannelNoscript';

const SUBSCRIBE_QUERY = 'sub_confirmation=1';

function parse(locale: (typeof SITE_LOCALE)[keyof typeof SITE_LOCALE]) {
  return new DOMParser().parseFromString(
    renderToStaticMarkup(<ChannelNoscript locale={locale} />),
    'text/html',
  );
}

function noteOf(doc: Document) {
  return doc.querySelector('.links-watch-note');
}

describe('ChannelNoscript', () => {
  it.each([
    [SITE_LOCALE.en, 'subscribe'],
    [SITE_LOCALE.pt, 'inscrever-se no canal'],
  ])(
    'keeps a subscribe link to the channel for a visitor without scripts (%s)',
    (locale, label) => {
      const doc = parse(locale);
      const link = within(document.adoptNode(doc.body)).getByRole('link', {
        name: new RegExp(label),
      });
      expect(link).toHaveAttribute('data-outbound', 'inscrever');

      expect(link?.getAttribute('href')).toContain(`${CHANNEL_URL}?${SUBSCRIBE_QUERY}`);
      expect(link?.textContent).toContain(label);
      expect(link?.getAttribute('target')).toBe('_blank');
    },
  );

  it.each([
    [SITE_LOCALE.en, 'The video needs JavaScript to show here. All videos are on the channel.'],
    [
      SITE_LOCALE.pt,
      'O vídeo precisa de JavaScript para aparecer aqui. Todos os vídeos estão no canal.',
    ],
  ])('says the video needs JavaScript and where to find it (%s)', (locale, sentence) => {
    expect(noteOf(parse(locale))?.textContent).toBe(sentence);
  });

  it('says the feed is not shown instead of leaving a loading state', () => {
    const doc = parse(SITE_LOCALE.en);

    expect(noteOf(doc)?.textContent).toBeTruthy();
    expect(doc.querySelector('[aria-busy="true"]')).toBeNull();
  });
});
