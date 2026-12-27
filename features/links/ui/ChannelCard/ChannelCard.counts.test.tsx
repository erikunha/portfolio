import { render, screen } from '@testing-library/react';
import { describe, expect, it } from 'vitest';
import { SITE_LOCALE } from '@/content/site-locale';
import type { ChannelFeed } from '@/features/links/server/feed';
import { VideoHistory } from '../VideoHistory/VideoHistory';
import { ChannelCard } from './ChannelCard';

const feedWith = (subscriberCount: number, videoCount: number, viewCount = 182): ChannelFeed => ({
  fetchedAt: '2026-08-31T19:00:00Z',
  latest: null,
  history: [
    {
      id: 'abc',
      title: 'Saia do Brasil',
      url: 'https://www.youtube.com/watch?v=abc',
      thumbnailUrl: 'https://i.ytimg.com/vi/abc/hqdefault.jpg',
      publishedAt: '2026-08-28T19:00:00+00:00',
      viewCount,
    },
  ],
  stats: { subscriberCount, videoCount },
  channelUrl: 'https://www.youtube.com/@eriknagringa',
});

describe('channel counts', () => {
  it.each([
    [SITE_LOCALE.en, 22, 8, '22 subscribers · 8 videos'],
    [SITE_LOCALE.pt, 22, 8, '22 inscritos · 8 vídeos'],
    [SITE_LOCALE.en, 1, 1, '1 subscriber · 1 video'],
    [SITE_LOCALE.pt, 1, 1, '1 inscrito · 1 vídeo'],
    [SITE_LOCALE.en, 0, 0, '0 subscribers · 0 videos'],
    [SITE_LOCALE.pt, 0, 0, '0 inscritos · 0 vídeos'],
  ])('name each number (%s, %i and %i)', (locale, subscribers, videos, expected) => {
    render(<ChannelCard locale={locale} feed={feedWith(subscribers, videos)} />);
    expect(screen.getByText(expected)).toBeVisible();
  });

  it.each([
    [SITE_LOCALE.en, 1, '1 view ·'],
    [SITE_LOCALE.pt, 1, '1 visualização ·'],
    [SITE_LOCALE.en, 182, '182 views ·'],
    [SITE_LOCALE.pt, 182, '182 visualizações ·'],
  ])('agree with the view count in the history (%s, %i)', (locale, views, expected) => {
    const { container } = render(<VideoHistory locale={locale} feed={feedWith(22, 8, views)} />);
    expect(container.textContent).toContain(expected);
  });
});
