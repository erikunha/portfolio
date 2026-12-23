import { render, screen } from '@testing-library/react';
import { describe, expect, it } from 'vitest';
import { linksContent } from '@/content/links';
import { SITE_LOCALE } from '@/content/site-locale';
import type { ChannelFeed } from '@/features/links/server/feed';
import { ChannelCard } from '../ChannelCard';
import { PlaylistCards } from '../PlaylistCards';
import { ProfileLines } from '../ProfileLines';
import { VideoHistory } from '../VideoHistory';

const CHANNEL_URL = 'https://www.youtube.com/@eriknagringa';
const video = (id: string) => ({
  id,
  title: `Video ${id}`,
  url: `https://www.youtube.com/watch?v=${id}`,
  thumbnailUrl: `https://i.ytimg.com/vi/${id}/hqdefault.jpg`,
  publishedAt: '2026-08-28T19:00:00+00:00',
  description: 'desc',
  duration: '14:32',
});
const feed: ChannelFeed = {
  fetchedAt: '2026-08-31T19:00:00Z',
  latest: video('a'),
  history: [video('b'), video('c')],
  stats: { subscriberCount: 12400, videoCount: 48 },
  channelUrl: CHANNEL_URL,
};

describe.each(Object.values(SITE_LOCALE))('/links new-tab anchors (%s)', (locale) => {
  const hint = `(${linksContent.copy.opensInNewTab[locale]})`;

  it.each([
    ['ChannelCard', () => <ChannelCard locale={locale} feed={feed} />],
    ['VideoHistory', () => <VideoHistory locale={locale} feed={feed} />],
    ['PlaylistCards', () => <PlaylistCards locale={locale} channelUrl={CHANNEL_URL} />],
    ['ProfileLines', () => <ProfileLines locale={locale} />],
  ])('%s tells a screen reader every new-tab link opens a new tab', (_name, ui) => {
    const { container } = render(ui());
    const anchors = screen
      .getAllByRole('link')
      .filter((link) => link.getAttribute('target') === '_blank');
    expect(anchors.length).toBeGreaterThan(0);
    expect(anchors).toEqual([
      ...container.querySelectorAll('a[target="_blank"]:not([aria-hidden="true"])'),
    ]);
    for (const anchor of anchors) {
      expect(anchor.textContent, anchor.getAttribute('href') ?? '').toContain(hint);
      expect(anchor, anchor.getAttribute('href') ?? '').toHaveAccessibleName(
        new RegExp(hint.slice(1, -1)),
      );
    }
  });
});
