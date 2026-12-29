import { useCallback, useEffect, useState } from 'react';
import type { PlaceFile, PlaceLanguage } from '@/lib/timezone/place-lookup';
import { cityStore } from './load-cities';

export function useCities(language: PlaceLanguage, wanted: boolean) {
  const [file, setFile] = useState<PlaceFile | null>(() => cityStore.loaded(language));
  const [failed, setFailed] = useState(false);

  const load = useCallback(() => {
    setFailed(false);
    cityStore.load(language).then(setFile, () => setFailed(true));
  }, [language]);

  useEffect(() => {
    if (wanted && !file && !failed) load();
  }, [wanted, file, failed, load]);

  useEffect(() => {
    if (!failed) return;
    window.addEventListener('online', load);
    return () => window.removeEventListener('online', load);
  }, [failed, load]);

  return { file, failed, load };
}
