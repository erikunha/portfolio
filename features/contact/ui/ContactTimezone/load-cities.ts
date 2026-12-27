import type { PlaceFile, PlaceLanguage } from '@/lib/timezone/place-lookup';

export const CITY_FILE_TIMEOUT_MS = 10_000;

const pending = new Map<PlaceLanguage, Promise<PlaceFile>>();

function isPlaceFile(value: unknown): value is PlaceFile {
  if (typeof value !== 'object' || value === null) return false;
  return ['cities', 'countries', 'zones'].every(
    (key) => typeof (value as Record<string, unknown>)[key] === 'object',
  );
}

async function fetchCities(language: PlaceLanguage): Promise<PlaceFile> {
  const abort = new AbortController();
  const timer = setTimeout(() => abort.abort(), CITY_FILE_TIMEOUT_MS);
  try {
    const response = await fetch(`/cities/${language}`, { signal: abort.signal });
    if (!response.ok) throw new Error(`city file answered ${response.status}`);
    const file: unknown = await response.json();
    if (!isPlaceFile(file)) throw new Error('city file cannot be read');
    return file;
  } finally {
    clearTimeout(timer);
  }
}

export function loadCities(language: PlaceLanguage): Promise<PlaceFile> {
  const shared = pending.get(language);
  if (shared !== undefined) return shared;
  const next = fetchCities(language).catch((error: unknown) => {
    pending.delete(language);
    throw error;
  });
  pending.set(language, next);
  return next;
}

export function forgetCities(): void {
  pending.clear();
}
