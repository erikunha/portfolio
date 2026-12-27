import type { SiteLocale } from './site-locale';

export const SHOT_SIZES = ['desktop', 'phone'] as const;
export const SHOT_KINDS = ['window', 'strip'] as const;
export type ShotSize = (typeof SHOT_SIZES)[number];
export type ShotKind = (typeof SHOT_KINDS)[number];

export const SHOT_VIEWPORT = {
  desktop: { width: 1280, height: 800 },
  phone: { width: 390, height: 844 },
} as const satisfies Record<ShotSize, { width: number; height: number }>;

const SHOT_WINDOW = {
  desktop: { width: 816, height: 387 },
  phone: { width: 345, height: 227 },
} as const satisfies Record<ShotSize, { width: number; height: number }>;
export const SHOT_OUTPUT_WIDTH: Record<ShotSize, number> = { desktop: 1632, phone: 780 };
const SECTION_WIDTH: Record<ShotSize, number> = { desktop: 1136, phone: 358 };
export const SHOT_MARGIN = 16;
const SHOT_FADE = 56;
const WHOLE_LIMIT = 1.12;
const PAN_LIMIT = 1.5;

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

const fittingHeight = (size: ShotSize, sectionWidth: number) =>
  ((sectionWidth + 2 * SHOT_MARGIN) * SHOT_WINDOW[size].height) / SHOT_WINDOW[size].width;

const storedSection = (size: ShotSize, id: string) => ({
  width: SECTION_WIDTH[size],
  height: SECTION_HEIGHTS[size][id] ?? STRIP_TILE_MIN_PX,
});

function isLongShot(size: ShotSize, id: string) {
  const { width, height } = storedSection(size, id);
  return height > fittingHeight(size, width) * WHOLE_LIMIT;
}

export function shotFrame(size: ShotSize, id: string, section = storedSection(size, id)) {
  const width = section.width + 2 * SHOT_MARGIN;
  const framed = section.height + 2 * SHOT_MARGIN;
  if (!isLongShot(size, id)) {
    return { width, height: framed, long: false, fade: 0, truncated: false };
  }
  const fade = (SHOT_FADE * width) / SHOT_WINDOW[size].width;
  const limit = fittingHeight(size, section.width) * PAN_LIMIT;
  return {
    width,
    height: Math.min(framed, limit) + fade,
    long: true,
    fade,
    truncated: framed > limit,
  };
}

export const shotAsset = (locale: SiteLocale, size: ShotSize, kind: ShotKind, id: string) =>
  `${locale}-${size}-${kind}-${id}.${SHOT_EXTENSION}`;

const shotSource = (locale: SiteLocale, size: ShotSize, kind: ShotKind, id: string) =>
  `${SHOT_ROUTE}/${locale}/${size}/${kind}/${id}.${SHOT_EXTENSION}`;

export function windowShot(locale: SiteLocale, id: string, size: ShotSize) {
  const { width, height, long } = shotFrame(size, id);
  return {
    src: shotSource(locale, size, 'window', id),
    width: Math.round(width),
    height: Math.round(height),
    long,
  };
}

export const stripTile = (locale: SiteLocale, id: string, size: ShotSize) => ({
  src: shotSource(locale, size, 'strip', id),
  height: SECTION_HEIGHTS[size][id] ?? STRIP_TILE_MIN_PX,
});
