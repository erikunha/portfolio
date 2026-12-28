import type { PlaceFile, PlaceLanguage } from '@/lib/timezone/place-lookup';
import { decodePlaces, type PlaceWire } from '@/lib/timezone/place-wire';
import { usablePlaces } from '@/lib/timezone/usable-places';
import { zoneOffsetMinutes } from '@/lib/timezone/zones';

export const CITY_FILE_TIMEOUT_MS = 10_000;

const pending = new Map<PlaceLanguage, Promise<PlaceFile>>();
const loaded = new Map<PlaceLanguage, PlaceFile>();

const loadedCities = (language: PlaceLanguage) => loaded.get(language) ?? null;

function isPlaceWire(value: unknown): value is PlaceWire {
  if (typeof value !== 'object' || value === null) return false;
  return typeof (value as Record<string, unknown>).names === 'string';
}

function browserKnows(zone: string): boolean {
  try {
    zoneOffsetMinutes(zone, new Date());
    return true;
  } catch {
    return false;
  }
}

async function fetchCities(language: PlaceLanguage): Promise<PlaceFile> {
  const abort = new AbortController();
  const timer = setTimeout(() => abort.abort(), CITY_FILE_TIMEOUT_MS);
  try {
    const response = await fetch(`/cities/${language}`, { signal: abort.signal });
    if (!response.ok) throw new Error(`city file answered ${response.status}`);
    const file: unknown = await response.json();
    if (!isPlaceWire(file)) throw new Error('city file cannot be read');
    const places = usablePlaces(decodePlaces(file), browserKnows);
    loaded.set(language, places);
    return places;
  } finally {
    clearTimeout(timer);
  }
}

function loadCities(language: PlaceLanguage): Promise<PlaceFile> {
  const shared = pending.get(language);
  if (shared !== undefined) return shared;
  const next = fetchCities(language).catch((error: unknown) => {
    pending.delete(language);
    throw error;
  });
  pending.set(language, next);
  return next;
}

function forgetCities(): void {
  pending.clear();
  loaded.clear();
}

export const cityStore = {
  load: loadCities,
  loaded: loadedCities,
  forget: forgetCities,
};
