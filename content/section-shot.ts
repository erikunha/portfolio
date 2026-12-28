import type { SiteLocale } from './site-locale';

export const SHOT_SIZES = ['desktop', 'phone'] as const;
export const SHOT_KINDS = ['window', 'strip'] as const;
export type ShotSize = (typeof SHOT_SIZES)[number];
export type ShotKind = (typeof SHOT_KINDS)[number];

export const SHOT_VIEWPORT = {
  desktop: { width: 1280, height: 800 },
  phone: { width: 390, height: 844 },
} as const satisfies Record<ShotSize, { width: number; height: number }>;

export const SHOT_OUTPUT_WIDTH: Record<ShotSize, number> = { desktop: 1628, phone: 780 };
const SECTION_WIDTH: Record<ShotSize, number> = { desktop: 1136, phone: 358 };
export const SHOT_MARGIN = 16;

export const SHOT_EXTENSION = 'avif';
const SHOT_ROUTE = '/menu-shots';
const STRIP_TILE_MIN_PX = 44;

export const SECTION_HEIGHTS: Record<ShotSize, Readonly<Record<string, number>>> = {
  desktop: {
    bio: 573,
    'sec-shell': 567,
    'sec-readme': 2474,
    'sec-contact': 1034,
    'sec-live-metrics': 460,
    'sec-projects': 1380,
    'sec-github': 600,
    'sec-git-log': 1639,
    'sec-guitar': 1168,
    'sec-hottest-takes': 1412,
  },
  phone: {
    bio: 888,
    'sec-shell': 1022,
    'sec-readme': 4576,
    'sec-contact': 2491,
    'sec-live-metrics': 954,
    'sec-projects': 3649,
    'sec-github': 600,
    'sec-git-log': 2614,
    'sec-guitar': 3365,
    'sec-hottest-takes': 2944,
  },
};

export const shotAsset = (locale: SiteLocale, size: ShotSize, kind: ShotKind, id: string) =>
  `${locale}-${size}-${kind}-${id}.${SHOT_EXTENSION}`;

const shotSource = (locale: SiteLocale, size: ShotSize, kind: ShotKind, id: string) =>
  `${SHOT_ROUTE}/${locale}/${size}/${kind}/${id}.${SHOT_EXTENSION}`;

export const windowShot = (locale: SiteLocale, id: string, size: ShotSize) => ({
  src: shotSource(locale, size, 'window', id),
  width: SECTION_WIDTH[size] + 2 * SHOT_MARGIN,
  height: (SECTION_HEIGHTS[size][id] ?? STRIP_TILE_MIN_PX) + 2 * SHOT_MARGIN,
});

export const stripTile = (locale: SiteLocale, id: string, size: ShotSize) => ({
  src: shotSource(locale, size, 'strip', id),
  height: SECTION_HEIGHTS[size][id] ?? STRIP_TILE_MIN_PX,
});
