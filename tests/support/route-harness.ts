import { NextRequest } from 'next/server';

const JSON_HEADERS = { 'Content-Type': 'application/json' };
const DEFAULT_METHOD = 'POST';

export interface RouteCall {
  url: string;
  method?: string;
  body?: unknown;
  headers?: Record<string, string>;
}

export interface RouteResult {
  status: number;
  headers: Headers;
  text: string;
  json: () => unknown;
}

export type RouteHandler = (request: NextRequest) => Response | Promise<Response>;

const encodeBody = (body: unknown): string | undefined =>
  body === undefined || typeof body === 'string' ? body : JSON.stringify(body);

export async function callRoute(handler: RouteHandler, call: RouteCall): Promise<RouteResult> {
  const body = encodeBody(call.body);
  const request = new NextRequest(call.url, {
    method: call.method ?? DEFAULT_METHOD,
    headers: { ...JSON_HEADERS, ...call.headers },
    ...(body === undefined ? {} : { body }),
  });
  const response = await handler(request);
  const text = await response.text();
  return {
    status: response.status,
    headers: response.headers,
    text,
    json: () => JSON.parse(text),
  };
}
