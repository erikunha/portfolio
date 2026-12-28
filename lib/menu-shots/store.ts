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
const UPSTREAM_TIMEOUT_MS = 10_000;
const PICTURE_LIMIT_BYTES = 524_288;
const MANIFEST_LIMIT_BYTES = 65_536;
const MANIFEST_NAME = 'manifest.json';
const PREFIX_SHAPE = /^[A-Za-z0-9-]{1,64}$/;

export type ShotAddress = {
  prefix: string;
  locale: string;
  size: string;
  kind: string;
  file: string;
};
type ReleasedSets = { prefix: string; prefixes: string[] };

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

async function download(name: string, limit: number): Promise<Uint8Array<ArrayBuffer>> {
  const response = await fetch(`${SHOT_RELEASE_URL}/${name}`, {
    signal: AbortSignal.timeout(UPSTREAM_TIMEOUT_MS),
  });
  if (!response.ok) throw new Error(`menu shot ${name}: release answered ${response.status}`);
  const declared = Number(response.headers.get('content-length'));
  const bytes = declared > limit ? null : new Uint8Array(await response.arrayBuffer());
  if (!bytes || bytes.length > limit) throw new Error(`menu shot ${name}: larger than ${limit} B`);
  return bytes;
}

const isPrefix = (value: unknown): value is string =>
  typeof value === 'string' && PREFIX_SHAPE.test(value);

async function releasedSets(): Promise<ReleasedSets | null> {
  'use cache';
  try {
    const bytes = await download(MANIFEST_NAME, MANIFEST_LIMIT_BYTES);
    const { prefix, prefixes } = JSON.parse(new TextDecoder().decode(bytes)) as {
      prefix?: unknown;
      prefixes?: unknown;
    };
    if (!isPrefix(prefix)) throw new Error('menu shot manifest: no usable prefix');
    cacheLife({ stale: FRESH_SECONDS, revalidate: FRESH_SECONDS, expire: KEPT_SECONDS });
    const kept = Array.isArray(prefixes) ? prefixes.filter(isPrefix) : [];
    return { prefix, prefixes: [prefix, ...kept] };
  } catch {
    cacheLife('minutes');
    return null;
  }
}

export async function shotPrefix(): Promise<string> {
  if (localStore()) return 'local';
  return (await releasedSets())?.prefix ?? 'none';
}

async function releasedShot(name: string): Promise<Uint8Array<ArrayBuffer>> {
  'use cache';
  cacheLife({ stale: FRESH_SECONDS, revalidate: FRESH_SECONDS, expire: KEPT_SECONDS });
  return download(name, PICTURE_LIMIT_BYTES);
}

export async function shotBytes(address: ShotAddress): Promise<Uint8Array<ArrayBuffer> | null> {
  const asset = shotAssetName(address);
  if (!asset) return null;
  const directory = localStore();
  try {
    if (directory) {
      return new Uint8Array(await readFile(join(/* turbopackIgnore: true */ directory, asset)));
    }
    const sets = await releasedSets();
    if (!sets?.prefixes.includes(address.prefix)) return null;
    return await releasedShot(`${address.prefix}-${asset}`);
  } catch {
    return null;
  }
}
