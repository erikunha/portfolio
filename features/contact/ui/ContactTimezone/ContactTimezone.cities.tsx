import { vi } from 'vitest';
import { CITIES } from '@/content/cities';
import { buildPlaces } from '@/lib/timezone/build-places';
import type { PlaceLanguage } from '@/lib/timezone/place-lookup';
import { encodePlaces } from '@/lib/timezone/place-wire';
import { forgetCities, loadCities } from './load-cities';

export const cityFile = (language: PlaceLanguage) =>
  Response.json(encodePlaces(buildPlaces(language, CITIES)));

export async function preloadCities() {
  forgetCities();
  vi.stubGlobal('fetch', (address: string) =>
    Promise.resolve(cityFile(address.endsWith('pt') ? 'pt' : 'en')),
  );
  await Promise.all([loadCities('en'), loadCities('pt')]);
  vi.unstubAllGlobals();
}
