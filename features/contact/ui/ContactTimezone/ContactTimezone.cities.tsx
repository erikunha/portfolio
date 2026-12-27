import { vi } from 'vitest';
import { CITIES } from '@/content/cities';
import { buildPlaces } from '@/lib/timezone/build-places';
import { encodePlaces } from '@/lib/timezone/place-wire';
import { forgetCities, loadCities } from './load-cities';

export async function preloadCities() {
  forgetCities();
  vi.stubGlobal('fetch', (address: string) =>
    Promise.resolve(
      Response.json(encodePlaces(buildPlaces(address.endsWith('pt') ? 'pt' : 'en', CITIES))),
    ),
  );
  await Promise.all([loadCities('en'), loadCities('pt')]);
  vi.unstubAllGlobals();
}
