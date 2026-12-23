import { describe, expect, it } from 'vitest';
import {
  canonicalThumbnailUrl,
  isShort,
  type PlaylistItemsPayload,
  parseFeed,
  parseIsoDuration,
  parsePlaylistItems,
} from '@/features/links/model/youtube';

const FEED = `<?xml version="1.0" encoding="UTF-8"?>
<feed xmlns:yt="http://www.youtube.com/xml/schemas/2015" xmlns:media="http://search.yahoo.com/mrss/" xmlns="http://www.w3.org/2005/Atom">
  <title>Erik na Gringa</title>
  <entry>
    <yt:videoId>dQw4w9WgXcQ</yt:videoId>
    <title>Montei um time de 12 agentes &amp; ele fez a sprint</title>
    <link rel="alternate" href="https://www.youtube.com/watch?v=dQw4w9WgXcQ"/>
    <published>2026-08-28T19:00:00+00:00</published>
    <media:group>
      <media:thumbnail url="https://i.ytimg.com/vi/dQw4w9WgXcQ/hqdefault.jpg" width="480" height="360"/>
      <media:description>O setup completo de context engineering.</media:description>
    </media:group>
  </entry>
  <entry>
    <yt:videoId>abc12345678</yt:videoId>
    <title>Segundo vídeo</title>
    <link rel="alternate" href="https://www.youtube.com/watch?v=abc12345678"/>
    <published>2026-08-20T19:00:00+00:00</published>
    <media:group>
      <media:thumbnail url="https://i.ytimg.com/vi/abc12345678/hqdefault.jpg" width="480" height="360"/>
    </media:group>
  </entry>
</feed>`;

describe('parseFeed', () => {
  it('reads every entry in document order', () => {
    const videos = parseFeed(FEED);
    expect(videos.map((v) => v.id)).toEqual(['dQw4w9WgXcQ', 'abc12345678']);
  });

  it('decodes XML entities in the title so "&amp;" never reaches the DOM as text', () => {
    expect(parseFeed(FEED)[0]?.title).toBe('Montei um time de 12 agentes & ele fez a sprint');
  });

  it('carries the watch url, thumbnail and published date', () => {
    const first = parseFeed(FEED)[0];
    expect(first?.url).toBe('https://www.youtube.com/watch?v=dQw4w9WgXcQ');
    expect(first?.thumbnailUrl).toBe('https://i.ytimg.com/vi/dQw4w9WgXcQ/hqdefault.jpg');
    expect(first?.publishedAt).toBe('2026-08-28T19:00:00+00:00');
  });

  it('leaves description undefined when the entry omits it rather than inventing one', () => {
    expect(parseFeed(FEED)[1]?.description).toBeUndefined();
  });

  it('reports no videos for a malformed feed instead of throwing into the render', () => {
    expect(parseFeed('<html>404</html>')).toEqual([]);
    expect(parseFeed('')).toEqual([]);
  });

  it('skips an entry with no video id: an entry it cannot link to is not a video', () => {
    const broken = FEED.replace('<yt:videoId>dQw4w9WgXcQ</yt:videoId>', '');
    expect(parseFeed(broken).map((v) => v.id)).toEqual(['abc12345678']);
  });

  describe('thumbnail host normalization', () => {
    const feedWithThumbnails = (first: string, second: string) =>
      FEED.replace('https://i.ytimg.com/vi/dQw4w9WgXcQ/hqdefault.jpg', first).replace(
        'https://i.ytimg.com/vi/abc12345678/hqdefault.jpg',
        second,
      );

    it('rewrites every shard thumbnail to i.ytimg.com so /_next/image accepts it', () => {
      const videos = parseFeed(
        feedWithThumbnails(
          'https://i3.ytimg.com/vi/dQw4w9WgXcQ/hqdefault.jpg',
          'https://i0.ytimg.com/vi/abc12345678/hqdefault.jpg',
        ),
      );
      expect(videos.map((v) => v.thumbnailUrl)).toEqual([
        'https://i.ytimg.com/vi/dQw4w9WgXcQ/hqdefault.jpg',
        'https://i.ytimg.com/vi/abc12345678/hqdefault.jpg',
      ]);
    });

    it('keeps the query string of a shard thumbnail', () => {
      const videos = parseFeed(
        feedWithThumbnails(
          'https://i3.ytimg.com/vi/dQw4w9WgXcQ/hqdefault.jpg?sqp=abc&amp;rs=def',
          'https://i.ytimg.com/vi/abc12345678/hqdefault.jpg',
        ),
      );
      expect(videos[0]?.thumbnailUrl).toBe(
        'https://i.ytimg.com/vi/dQw4w9WgXcQ/hqdefault.jpg?sqp=abc&rs=def',
      );
    });

    it('passes a host that is not a ytimg shard through unchanged', () => {
      const other = 'https://img.example.com/vi/dQw4w9WgXcQ/hqdefault.jpg';
      const lookalike = 'https://i3.ytimg.com.evil.example/vi/abc12345678/hqdefault.jpg';
      const videos = parseFeed(feedWithThumbnails(other, lookalike));
      expect(videos.map((v) => v.thumbnailUrl)).toEqual([other, lookalike]);
    });
  });
});

describe('parseIsoDuration', () => {
  it('formats minutes and seconds', () => {
    expect(parseIsoDuration('PT14M32S')).toBe('14:32');
  });

  it('formats hours', () => {
    expect(parseIsoDuration('PT1H2M3S')).toBe('1:02:03');
  });

  it('pads a bare seconds duration', () => {
    expect(parseIsoDuration('PT7S')).toBe('0:07');
  });

  it('returns null for an unparseable duration so the field is omitted, not zeroed', () => {
    expect(parseIsoDuration('')).toBeNull();
    expect(parseIsoDuration('14:32')).toBeNull();
  });
});

describe('parsePlaylistItems', () => {
  const item = (id: string, privacyStatus = 'public') => ({
    snippet: {
      title: `Video ${id}`,
      publishedAt: '2026-10-01T12:00:00Z',
      description: `About ${id}`,
      resourceId: { videoId: id },
    },
    status: { privacyStatus },
  });

  it('maps upload playlist items to feed videos with canonical urls and thumbnails', async () => {
    const { parsePlaylistItems } = await import('@/features/links/model/youtube');
    expect(parsePlaylistItems({ items: [item('abc')] })).toEqual([
      {
        id: 'abc',
        title: 'Video abc',
        url: 'https://www.youtube.com/watch?v=abc',
        thumbnailUrl: 'https://i.ytimg.com/vi/abc/hqdefault.jpg',
        publishedAt: '2026-10-01T12:00:00Z',
        description: 'About abc',
      },
    ]);
  });

  it('skips private, unlisted and malformed items and honours the limit', async () => {
    const { parsePlaylistItems } = await import('@/features/links/model/youtube');
    const payload = {
      items: [
        item('a'),
        item('p', 'private'),
        item('u', 'unlisted'),
        { snippet: {} },
        item('b'),
        item('c'),
      ],
    };
    expect(parsePlaylistItems(payload, 2).map((v) => v.id)).toEqual(['a', 'b']);
  });

  it('returns an empty list for a payload with no items', async () => {
    const { parsePlaylistItems } = await import('@/features/links/model/youtube');
    expect(parsePlaylistItems({})).toEqual([]);
  });
});

const oneEntry = (inner: string, attributes = '') =>
  `<feed><entry${attributes}><yt:videoId>id1</yt:videoId><published>2026-10-01</published>${inner}</entry></feed>`;

describe('parseFeed text decoding', () => {
  it.each([
    ['a &lt;b&gt; &quot;c&quot; &apos;d&apos; &AMP; e', 'a <b> "c" \'d\' & e'],
    ['caf&#233; &#8212; &#x1F600;&#X41;', 'caf\u00e9 \u2014 \u{1F600}A'],
    ['100&nbsp;%', '100&nbsp;%'],
    ['  padded  ', 'padded'],
    ['<![CDATA[one two]]> and <![CDATA[<three>]]>', 'one two and <three>'],
    ['<![CDATA[&amp; &#65;]]> &amp; <![CDATA[&lt;]]>', '&amp; &#65; & &lt;'],
    ['a &#1114112; b &#x110000; c &#99999999999;', 'a &#1114112; b &#x110000; c &#99999999999;'],
    ['&amp;lt; &#38;lt; &constructor; &nbsp;', '&lt; &lt; &constructor; &nbsp;'],
    ['<![CDATA[about <![CDATA[ sections]]>', 'about <![CDATA[ sections'],
    ['&lt;b&gt; <![CDATA[left open', '<b> <![CDATA[left open'],
    ['&#0; &#xD800; &#57343;', '&#0; &#xD800; &#57343;'],
    ['&#x10FFFF;&#55295;&#57344;', '\u{10FFFF}\uD7FF\uE000'],
  ])('reads the title %s as %s', (raw, title) => {
    expect(parseFeed(oneEntry(`<title>${raw}</title>`))[0]?.title).toBe(title);
  });
});

describe('parseFeed markup variants', () => {
  it('reads an entry and a title that carry attributes', () => {
    const xml = oneEntry('<title type="text">Named</title>', ' xml:lang="pt-BR"');
    expect(parseFeed(xml)[0]?.title).toBe('Named');
  });

  it.each([
    ['rel first', '<link  rel="alternate"  href="https://www.youtube.com/shorts/id1"/>'],
    ['href first', '<link href="https://www.youtube.com/shorts/id1" rel="alternate"/>'],
    [
      'after another link',
      '<link rel="self" href="https://example.com/self"/><link hreflang="pt" rel="alternate" href="https://www.youtube.com/shorts/id1"/>',
    ],
  ])('reads the alternate link written %s', (_label, link) => {
    expect(parseFeed(oneEntry(`<title>t</title>${link}`))[0]?.url).toBe(
      'https://www.youtube.com/shorts/id1',
    );
  });

  it('reads a thumbnail url that follows another attribute', () => {
    const xml = oneEntry(
      '<title>t</title><media:thumbnail width="480"  url="https://i2.ytimg.com/vi/id1/mq.jpg"/>',
    );
    expect(parseFeed(xml)[0]?.thumbnailUrl).toBe('https://i.ytimg.com/vi/id1/mq.jpg');
  });

  it('builds the watch url and thumbnail from the id when the entry has neither', () => {
    expect(parseFeed(oneEntry('<title>t</title>'))).toEqual([
      {
        id: 'id1',
        title: 't',
        publishedAt: '2026-10-01',
        url: 'https://www.youtube.com/watch?v=id1',
        thumbnailUrl: 'https://i.ytimg.com/vi/id1/hqdefault.jpg',
      },
    ]);
  });

  it('keeps a description that spans lines', () => {
    const xml = oneEntry('<title>t</title><media:description>a b\nc</media:description>');
    expect(parseFeed(xml)[0]?.description).toBe('a b\nc');
  });

  it('keeps a video whose description quotes an entry tag', () => {
    const xml = oneEntry(
      '<title>t</title><media:description><![CDATA[use <entry> tags]]></media:description>',
    );
    expect(parseFeed(xml)[0]?.description).toBe('use <entry> tags');
  });

  it('omits an empty description instead of carrying a blank one', () => {
    const xml = oneEntry('<title>t</title><media:description></media:description>');
    expect(parseFeed(xml)[0]).not.toHaveProperty('description');
  });

  it('stops at the limit', () => {
    expect(parseFeed(FEED, 1).map((video) => video.id)).toEqual(['dQw4w9WgXcQ']);
  });
});

describe('canonicalThumbnailUrl', () => {
  it.each(['https://example.com/?from=https://i3.ytimg.com/a', 'https://ix.ytimg.com/a.jpg'])(
    'leaves %s alone: only a numbered shard at the start is rewritten',
    (url) => {
      expect(canonicalThumbnailUrl(url)).toBe(url);
    },
  );
});

describe('parseIsoDuration fields', () => {
  it.each([
    ['PT1H', '1:00:00'],
    ['PT5M', '5:00'],
    ['PT12H34M56S', '12:34:56'],
    ['P1DT2M', '24:02:00'],
    ['P12DT3S', '288:00:03'],
    ['P1D', '24:00:00'],
  ])('reads %s as %s', (iso, clock) => {
    expect(parseIsoDuration(iso)).toBe(clock);
  });

  it.each(['P', 'PT', 'P0D', 'xPT1M', 'PT1Mx'])('refuses %s', (iso) => {
    expect(parseIsoDuration(iso)).toBeNull();
  });
});

describe('isShort', () => {
  const video = {
    id: 'a',
    title: 't',
    url: 'https://www.youtube.com/watch?v=a',
    thumbnailUrl: 'https://i.ytimg.com/vi/a/hqdefault.jpg',
    publishedAt: '2026-10-01',
  };

  it('trusts a shorts url even with no known duration', () => {
    expect(isShort({ ...video, url: 'https://www.youtube.com/shorts/a' })).toBe(true);
  });

  it.each([
    [undefined, false],
    ['3:00', true],
    ['3:01', false],
    ['0:01:00', true],
    ['1:00:00', false],
    ['45', false],
    ['0:0:0:45', false],
    ['1:xx', false],
  ])('judges a duration of %s as short: %s', (duration, expected) => {
    expect(isShort({ ...video, duration })).toBe(expected);
  });
});

describe('parsePlaylistItems incomplete items', () => {
  const title = 't';
  const publishedAt = '2026-10-01';
  const resourceId = { videoId: 'a' };
  const snippet = { title, publishedAt, resourceId };
  const status = { privacyStatus: 'public' };

  type Item = NonNullable<PlaylistItemsPayload['items']>[number];

  it.each<[string, Item]>([
    ['no snippet', {}],
    ['no resource id', { snippet: { title, publishedAt } }],
    ['no video id', { snippet: { title, publishedAt, resourceId: {} } }],
    ['no title', { snippet: { publishedAt, resourceId } }],
    ['no publish date', { snippet: { title, resourceId } }],
  ])('skips a public item with %s', (_label, incomplete) => {
    expect(parsePlaylistItems({ items: [{ ...incomplete, status }] })).toEqual([]);
  });

  it('omits the description when the upload has none', () => {
    const [first] = parsePlaylistItems({ items: [{ snippet, status }] });
    expect(first).not.toHaveProperty('description');
  });
});
