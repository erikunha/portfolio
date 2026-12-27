import { readFile } from 'node:fs/promises';
import { join } from 'node:path';
import { cacheLife } from 'next/cache';
import { SECTION_REGISTRY } from '@/content/section-registry';
import {
  SHOT_EXTENSION,
  SHOT_KINDS,
  SHOT_SIZES,
  type ShotKind,
  type ShotSize,
  shotAsset,
} from '@/content/section-shot';
import { SITE_LOCALES, type SiteLocale } from '@/content/site-locale';
import { HOURS_PER_DAY, SECONDS_PER_HOUR } from '@/lib/time/time';

const SHOT_RELEASE_URL = 'https://github.com/erikunha/portfolio/releases/download/menu-shots';
const KEPT_DAYS = 30;
const FRESH_SECONDS = SECONDS_PER_HOUR;
const KEPT_SECONDS = KEPT_DAYS * HOURS_PER_DAY * SECONDS_PER_HOUR;

export type ShotAddress = { locale: string; size: string; kind: string; file: string };

const isOneOf = <T extends string>(values: readonly T[], value: string): value is T =>
  (values as readonly string[]).includes(value);

export function shotAssetName({ locale, size, kind, file }: ShotAddress): string | null {
  const suffix = `.${SHOT_EXTENSION}`;
  const section = SECTION_REGISTRY.find(({ id }) => `${id}${suffix}` === file);
  if (!section) return null;
  if (!isOneOf<SiteLocale>(SITE_LOCALES, locale)) return null;
  if (!isOneOf<ShotSize>(SHOT_SIZES, size) || !isOneOf<ShotKind>(SHOT_KINDS, kind)) return null;
  return shotAsset(locale, size, kind, section.id);
}

const localStore = () =>
  // biome-ignore lint/style/noProcessEnv: a local preview switch and the platform flag that turns it off are not application configuration
  process.env.VERCEL ? undefined : process.env.MENU_SHOTS_DIR;

async function releasedShot(asset: string): Promise<Uint8Array<ArrayBuffer>> {
  'use cache';
  cacheLife({ stale: FRESH_SECONDS, revalidate: FRESH_SECONDS, expire: KEPT_SECONDS });
  const response = await fetch(`${SHOT_RELEASE_URL}/${asset}`);
  if (!response.ok) throw new Error(`menu shot ${asset}: release answered ${response.status}`);
  return new Uint8Array(await response.arrayBuffer());
}

export async function shotBytes(address: ShotAddress): Promise<Uint8Array<ArrayBuffer> | null> {
  const asset = shotAssetName(address);
  if (!asset) return null;
  const directory = localStore();
  try {
    if (!directory) return await releasedShot(asset);
    return new Uint8Array(await readFile(join(/* turbopackIgnore: true */ directory, asset)));
  } catch {
    return null;
  }
}
