import type { SiteLocale } from './site-locale';

export const SHOT_SIZES = ['desktop', 'phone'] as const;
export const SHOT_KINDS = ['window', 'strip'] as const;
export type ShotSize = (typeof SHOT_SIZES)[number];
export type ShotKind = (typeof SHOT_KINDS)[number];

export const SHOT_VIEWPORT = {
  desktop: { width: 1280, height: 800 },
  phone: { width: 390, height: 844 },
} as const satisfies Record<ShotSize, { width: number; height: number }>;

export const SHOT_EXTENSION = 'webp';
const SHOT_ROUTE = '/menu-shots';
const STRIP_TILE_MIN_PX = 44;

export const SECTION_HEIGHTS: Record<ShotSize, Readonly<Record<string, number>>> = {
  desktop: {
    bio: 669,
    'sec-shell': 615,
    'sec-readme': 2434,
    'sec-contact': 1118,
    'sec-live-metrics': 508,
    'sec-projects': 1341,
    'sec-github': 600,
    'sec-git-log': 1798,
    'sec-guitar': 1228,
    'sec-hottest-takes': 1100,
  },
  phone: {
    bio: 669,
    'sec-shell': 615,
    'sec-readme': 2434,
    'sec-contact': 1118,
    'sec-live-metrics': 508,
    'sec-projects': 1341,
    'sec-github': 600,
    'sec-git-log': 1798,
    'sec-guitar': 1228,
    'sec-hottest-takes': 1100,
  },
};

export const shotAsset = (locale: SiteLocale, size: ShotSize, kind: ShotKind, id: string) =>
  `${locale}-${size}-${kind}-${id}.${SHOT_EXTENSION}`;

const shotSource = (locale: SiteLocale, size: ShotSize, kind: ShotKind, id: string) =>
  `${SHOT_ROUTE}/${locale}/${size}/${kind}/${id}.${SHOT_EXTENSION}`;

export const windowShot = (locale: SiteLocale, id: string, size: ShotSize) => ({
  src: shotSource(locale, size, 'window', id),
  ...SHOT_VIEWPORT[size],
});

export const stripTile = (locale: SiteLocale, id: string, size: ShotSize) => ({
  src: shotSource(locale, size, 'strip', id),
  height: SECTION_HEIGHTS[size][id] ?? STRIP_TILE_MIN_PX,
});
