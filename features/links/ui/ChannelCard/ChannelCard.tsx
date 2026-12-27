import { EXTERNAL_LINK_PROPS, ExternalLink } from '@/components/ExternalLink';
import { OptimizedImage } from '@/components/OptimizedImage';
import { linksContent } from '@/content/links';
import { linksUi } from '@/content/links-ui';
import { SITE_HTML_LANG, SITE_LOCALE, type SiteLocale } from '@/content/site-locale';
import { Badge, Button } from '@/design-system';
import { formatCount } from '@/features/links/model/format';
import { formatRelative } from '@/features/links/model/relative-time';
import { withUtm } from '@/features/links/model/utm';
import type { ChannelFeed } from '@/features/links/server/feed';
import { SubscribeCta } from '../client/SubscribeCta.client';
import { IconYouTube } from '../LinkIcons';
import { NewTabHint } from '../NewTabHint';
import { SectionHeading } from '../SectionHeading';

const HEADING_ID = 'links-channel-heading';
const CHANNEL_GLYPH_PX = 16;
const THUMB_SIZES = '(min-width: 1024px) 62vw, (min-width: 768px) 50vw, 100vw';

type LatestVideo = NonNullable<ChannelFeed['latest']>;
type WatchProps = { locale: SiteLocale; latest: ChannelFeed['latest'] };

function WatchMedia({ locale, latest }: WatchProps) {
  const { copy } = linksContent;

  return (
    <div className="links-watch-media">
      {latest === null ? (
        <div
          aria-hidden="true"
          className="links-thumb-placeholder w-full border border-(color:--color-border) grid place-items-center text-signal-400 text-xs tracking-lg uppercase"
        >
          {copy.thumbPlaceholder[locale]}
        </div>
      ) : (
        <ExternalLink
          href={withUtm(latest.url, 'ultimo-video')}
          data-outbound="ultimo-video"
          tabIndex={-1}
          aria-hidden="true"
          className="block no-underline hover:opacity-92"
        >
          <span className="links-thumb w-full">
            <OptimizedImage
              src={latest.thumbnailUrl}
              alt=""
              fill
              preload
              fetchPriority="high"
              sizes={THUMB_SIZES}
              className="object-cover"
            />
          </span>
        </ExternalLink>
      )}
    </div>
  );
}

const FEED_LANG = SITE_HTML_LANG[SITE_LOCALE.pt];

function LatestDetails({
  locale,
  latest,
  fetchedAt,
}: {
  locale: SiteLocale;
  latest: LatestVideo;
  fetchedAt: ChannelFeed['fetchedAt'];
}) {
  const { copy } = linksContent;
  const publishedAgo =
    fetchedAt === null
      ? null
      : formatRelative(new Date(latest.publishedAt), locale, new Date(fetchedAt));
  const description = latest.description ?? '';

  return (
    <>
      <p className="links-watch-meta">
        <Badge variant="dot" size="sm">
          {copy.newBadge[locale]}
        </Badge>
        <span className="links-watch-age" hidden={publishedAgo === null}>
          {publishedAgo}
          {latest.duration ? ` · ${latest.duration}` : ''}
        </span>
      </p>
      <p className="links-watch-title">
        <ExternalLink
          href={withUtm(latest.url, 'ultimo-video-titulo')}
          data-outbound="ultimo-video-titulo"
        >
          <span translate="no" lang={FEED_LANG} data-from-feed="">
            {latest.title}
          </span>
          <NewTabHint text={copy.opensInNewTab[locale]} />
        </ExternalLink>
      </p>
      <p className="links-watch-desc line-clamp-4" hidden={description === ''}>
        {locale === SITE_LOCALE.pt ? description : copy.portugueseVideoNote[locale]}
      </p>
    </>
  );
}

function WatchBody({ locale, feed }: { locale: SiteLocale; feed: ChannelFeed }) {
  const { channel, copy } = linksContent;
  const { latest, stats, fetchedAt } = feed;

  const counts = [
    stats.subscriberCount === undefined
      ? null
      : formatCount(stats.subscriberCount, locale, copy.subscriberWords),
    stats.videoCount === undefined ? null : formatCount(stats.videoCount, locale, copy.videoWords),
  ].filter((part): part is string => part !== null);

  return (
    <div className="links-watch-body">
      <p className="links-watch-channel">
        <span className="links-watch-glyph">
          <IconYouTube size={CHANNEL_GLYPH_PX} />
        </span>
        <span translate="no" lang={FEED_LANG} data-from-feed="">
          {channel.name}
        </span>
        <span className="links-watch-handle">{channel.handle}</span>
        <span className="links-watch-counts" hidden={counts.length === 0}>
          {counts.join(' · ')}
        </span>
      </p>

      {latest === null ? (
        <p className="links-watch-note">{copy.feedUnavailable[locale]}</p>
      ) : (
        <LatestDetails locale={locale} latest={latest} fetchedAt={fetchedAt} />
      )}
    </div>
  );
}

function WatchActions({
  locale,
  latest,
  channelUrl,
}: WatchProps & { channelUrl: ChannelFeed['channelUrl'] }) {
  const { copy } = linksContent;
  const subscribeHref = `${channelUrl}?sub_confirmation=1`;

  return (
    <div data-testid="links-channel-actions" className="links-watch-actions">
      <SubscribeCta
        href={withUtm(subscribeHref, 'inscrever')}
        subscribedHref={withUtm(`${channelUrl}/videos`, 'inscrito-ver-videos')}
        subscribeLabel={copy.subscribe[locale]}
        subscribedLabel={copy.subscribedCta[locale]}
        outboundId="inscrever"
        newTabHint={copy.opensInNewTab[locale]}
      />
      {latest !== null && (
        <Button
          as="a"
          href={withUtm(latest.url, 'assistir')}
          {...EXTERNAL_LINK_PROPS}
          size="lg"
          variant="secondary"
          data-outbound="assistir"
        >
          {copy.watch[locale]} <span aria-hidden="true">{linksUi.arrow}</span>
          <NewTabHint text={copy.opensInNewTab[locale]} />
        </Button>
      )}
    </div>
  );
}

export function ChannelCard({ locale, feed }: { locale: SiteLocale; feed: ChannelFeed }) {
  const { copy } = linksContent;
  const { latest, channelUrl } = feed;

  return (
    <section className="links-col" data-col="channel" aria-labelledby={HEADING_ID}>
      <SectionHeading id={HEADING_ID}>{copy.watchHeading[locale]}</SectionHeading>

      <article className="links-channel-card links-watch">
        <WatchMedia locale={locale} latest={latest} />
        <WatchBody locale={locale} feed={feed} />
        <WatchActions locale={locale} latest={latest} channelUrl={channelUrl} />
      </article>
    </section>
  );
}
