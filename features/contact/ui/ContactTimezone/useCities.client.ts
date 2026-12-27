import { useCallback, useEffect, useState } from 'react';
import type { PlaceFile, PlaceLanguage } from '@/lib/timezone/place-lookup';
import { loadCities, loadedCities } from './load-cities';

export function useCities(language: PlaceLanguage, wanted: boolean) {
  const [file, setFile] = useState<PlaceFile | null>(() => loadedCities(language));
  const [failed, setFailed] = useState(false);

  const load = useCallback(() => {
    setFailed(false);
    loadCities(language).then(setFile, () => setFailed(true));
  }, [language]);

  useEffect(() => {
    if (wanted && !file) load();
  }, [wanted, file, load]);

  useEffect(() => {
    if (!failed) return;
    window.addEventListener('online', load);
    return () => window.removeEventListener('online', load);
  }, [failed, load]);

  return { file, failed, load };
}
