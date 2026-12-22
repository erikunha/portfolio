const REGISTRY_URL = 'https://registry.npmjs.org/';
const PACKAGE_NAME = /^(?:@[\w~*'()!.-]+\/)?[\w~*'()!-][\w~*'()!.-]*$/;
const ACCEPT_FULL_DOCUMENT = 'application/json';
const REQUEST_TIMEOUT_MS = 60_000;
const ATTEMPTS = 3;
const RETRY_DELAY_MS = 500;
const TOO_MANY_REQUESTS = 429;
const FIRST_SERVER_ERROR = 500;

export type RegistryFetch = (url: string, init: RequestInit) => Promise<Response>;

export interface RegistryClient {
  fetch: RegistryFetch;
  wait: (ms: number) => Promise<void>;
}

type Attempt = { document: unknown } | { failure: string; retry: boolean };

async function attempt(url: string, fetch: RegistryFetch): Promise<Attempt> {
  try {
    const response = await fetch(url, {
      headers: { accept: ACCEPT_FULL_DOCUMENT },
      signal: AbortSignal.timeout(REQUEST_TIMEOUT_MS),
    });
    if (!response.ok) {
      const retry = response.status === TOO_MANY_REQUESTS || response.status >= FIRST_SERVER_ERROR;
      return { failure: `the registry answered ${response.status}`, retry };
    }
    return { document: await response.json() };
  } catch (error) {
    return { failure: error instanceof Error ? error.message : String(error), retry: true };
  }
}

export async function fetchPackument(name: string, client: RegistryClient): Promise<unknown> {
  if (!PACKAGE_NAME.test(name)) throw new Error(`"${name}" is not a package name`);
  const url = `${REGISTRY_URL}${name.replaceAll('/', '%2F')}`;
  let outcome = await attempt(url, client.fetch);
  for (let tried = 1; tried < ATTEMPTS && 'retry' in outcome && outcome.retry; tried += 1) {
    await client.wait(RETRY_DELAY_MS * tried);
    outcome = await attempt(url, client.fetch);
  }
  if ('failure' in outcome) throw new Error(outcome.failure);
  return outcome.document;
}

export async function mapBounded<Item, Result>(
  items: readonly Item[],
  limit: number,
  work: (item: Item) => Promise<Result>,
): Promise<Result[]> {
  const results = new Array<Result>(items.length);
  const pending = items.entries();
  const drain = async (): Promise<void> => {
    for (const [index, item] of pending) results[index] = await work(item);
  };
  await Promise.all(Array.from({ length: Math.min(limit, items.length) }, drain));
  return results;
}
