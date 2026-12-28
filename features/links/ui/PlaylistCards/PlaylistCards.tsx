import { ExternalLink } from '@/components/ExternalLink';
import { linksContent } from '@/content/links';
import type { LinksPlaylist } from '@/content/links.schema';
import { linksUi } from '@/content/links-ui';
import type { SiteLocale } from '@/content/site-locale';
import { withUtm } from '@/features/links/model/utm';
import { cn } from '@/lib/class-names/cn';
import { NewTabHint } from '../NewTabHint';
import { SectionHeading } from '../SectionHeading';

const HEADING_ID = 'links-playlists-heading';
const PLAYLIST_ENDPOINT = 'https://www.youtube.com/playlist?list=';

const CARD_HOVER =
  'hover:border-(color:--color-accent) hover:bg-linear-to-b hover:from-(color:--color-accent-tint-light) hover:to-(color:--color-accent-tint-light)';
const TAG =
  'border border-(color:--color-border-strong) text-(color:--color-text) text-xs tracking-md py-0.5 px-1';
const ARROW = 'text-sm text-(color:--color-accent)';

function destination(playlist: LinksPlaylist, channelUrl: string): string {
  if (playlist.playlistId) return `${PLAYLIST_ENDPOINT}${playlist.playlistId}`;
  return `${channelUrl}/playlists`;
}

export function PlaylistCards({ locale, channelUrl }: { locale: SiteLocale; channelUrl: string }) {
  const { playlists, copy } = linksContent;
  const linkable = playlists.map((playlist) => ({
    playlist,
    href: destination(playlist, channelUrl),
  }));

  if (linkable.length === 0) return null;

  return (
    <section className="links-col" data-col="playlists" aria-labelledby={HEADING_ID}>
      <SectionHeading id={HEADING_ID}>{copy.playlistsHeading[locale]}</SectionHeading>

      <ul className="links-playlists list-none m-0 p-0">
        {linkable.map(({ playlist, href }) => (
          <li key={playlist.id}>
            <ExternalLink
              href={withUtm(href, `playlist-${playlist.id}`)}
              data-outbound={`playlist-${playlist.id}`}
              className={cn(
                'block h-full border border-(color:--color-border) p-4 no-underline bg-(color:--color-surface) transition-[border-color,background] duration-150 motion-off:transition-none',
                CARD_HOVER,
              )}
            >
              <span className="flex items-center justify-between gap-3">
                <span className="flex items-center gap-2">
                  <span className={TAG}>{playlist.tag[locale]}</span>
                  <span className="text-(color:--color-text) text-sm">
                    {playlist.title[locale]}
                  </span>
                </span>
                <span aria-hidden="true" className={ARROW}>
                  {linksUi.arrow}
                </span>
              </span>
              <span className="block mt-2 text-(color:--color-text-muted) text-xs text-pretty">
                {playlist.description[locale]}
              </span>
              <NewTabHint text={copy.opensInNewTab[locale]} />
            </ExternalLink>
          </li>
        ))}
      </ul>
    </section>
  );
}
