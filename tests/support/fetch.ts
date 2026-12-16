import { type Mock, vi } from 'vitest';

const JSON_CONTENT_TYPE = 'application/json';
const OK_STATUS = 200;
const FALLBACK_ORIGIN = 'http://localhost/';

export type FetchResponder = (request: Request) => Response | Promise<Response>;

export interface FetchStub {
  readonly fetch: Mock<typeof fetch>;
  requests: () => Request[];
  respondWith: (responder: FetchResponder) => void;
}

export function jsonResponse(body: unknown, init: ResponseInit = {}): Response {
  return new Response(JSON.stringify(body), {
    status: OK_STATUS,
    ...init,
    headers: { 'content-type': JSON_CONTENT_TYPE, ...init.headers },
  });
}

export function installFetch(responder: FetchResponder = () => jsonResponse({})): FetchStub {
  const seen: Request[] = [];
  let respond = responder;
  const fetchFake = vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
    const base = globalThis.location?.href ?? FALLBACK_ORIGIN;
    const request =
      input instanceof Request
        ? new Request(input, init)
        : new Request(new URL(String(input), base), init);
    seen.push(request.clone());
    return respond(request);
  });
  vi.stubGlobal('fetch', fetchFake);
  return {
    fetch: fetchFake as unknown as Mock<typeof fetch>,
    requests: () => [...seen],
    respondWith: (next) => {
      respond = next;
    },
  };
}
