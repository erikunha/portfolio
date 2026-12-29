import { useEffect } from 'react';
import { FAILED_ADDRESS_MARK } from './failed-address';
import { readText } from './read-thrown';

const retriedInPlace = new Set<unknown>();

function loadAddressAgain(): void {
  const { pathname, search, hash } = window.location;
  const kept = search === FAILED_ADDRESS_MARK ? '' : search;
  window.history.replaceState(null, '', `${pathname}${FAILED_ADDRESS_MARK}${hash}`);
  window.location.replace(`${pathname}${kept}${hash}`);
}

export function useRetryFailedPage(error: unknown, retry: () => void): () => void {
  useEffect(() => {
    if (retriedInPlace.delete(error)) loadAddressAgain();
  });

  if (readText(error, 'digest')) return loadAddressAgain;
  return () => {
    retriedInPlace.add(error);
    retry();
  };
}
