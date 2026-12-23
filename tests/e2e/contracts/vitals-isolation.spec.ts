import http from 'node:http';
import type { AddressInfo, Socket } from 'node:net';
import { holdBoundaries } from '@/tests/e2e/_helpers/held-boundaries';
import { withContext } from '@/tests/e2e/_helpers/manual-context';
import { expect, type Page, test } from '@/tests/e2e/_helpers/test';
import { VITALS_STUB_STATUS } from '@/tests/e2e/_helpers/vitals-stub';

const LOOPBACK_HOST = '127.0.0.1';
const VITALS_PATH = '/api/vitals';
const PAGE_PATH = '/beacon';
const COUNTER_STATUS = 202;
const PAGE_OVERRIDE_STATUS = 200;
const OK_STATUS = 200;
const NOT_FOUND_STATUS = 404;
const HTML_CONTENT_TYPE = 'text/html; charset=utf-8';
const SWAP_MARKER = '$RC("B:0")';
const HELD_MARKER = 'void("B:0")';
const BEACON_BODY = '{"automated":true}';
const PAGE_DOCUMENT = `<!doctype html><title>beacon</title><p id="marker">${SWAP_MARKER}</p>`;
const THROWN = 'the body of the test failed';

interface CountingServer {
  readonly origin: string;
  readonly beacons: () => number;
  readonly close: () => Promise<void>;
}

async function startCountingServer(): Promise<CountingServer> {
  let beacons = 0;
  const sockets = new Set<Socket>();
  const server = http.createServer((request, response) => {
    const path = new URL(request.url ?? '/', `http://${LOOPBACK_HOST}`).pathname;
    if (path === VITALS_PATH) {
      beacons += 1;
      request.resume();
      request.on('end', () => {
        response.writeHead(COUNTER_STATUS);
        response.end();
      });
      return;
    }
    if (path === PAGE_PATH) {
      response.writeHead(OK_STATUS, { 'content-type': HTML_CONTENT_TYPE });
      response.end(PAGE_DOCUMENT);
      return;
    }
    response.writeHead(NOT_FOUND_STATUS);
    response.end();
  });
  server.on('connection', (socket) => {
    sockets.add(socket);
    socket.on('close', () => sockets.delete(socket));
  });
  await new Promise<void>((resolve) => server.listen(0, LOOPBACK_HOST, resolve));
  const { port } = server.address() as AddressInfo;
  return {
    origin: `http://${LOOPBACK_HOST}:${port}`,
    beacons: () => beacons,
    close: () =>
      new Promise<void>((resolve) => {
        for (const socket of sockets) socket.destroy();
        server.close(() => resolve());
      }),
  };
}

async function beaconStatus(page: Page, origin: string): Promise<number> {
  await page.goto(`${origin}${PAGE_PATH}`);
  const answered = page.waitForResponse(
    (response) => new URL(response.url()).pathname === VITALS_PATH,
  );
  expect(
    await page.evaluate(([path, body]) => navigator.sendBeacon(String(path), String(body)), [
      VITALS_PATH,
      BEACON_BODY,
    ] as const),
  ).toBe(true);
  return (await answered).status();
}

test.describe('every browser context of a test answers the vitals beacon itself', {
  tag: '@cross-browser',
}, () => {
  let server: CountingServer;

  test.beforeEach(async () => {
    server = await startCountingServer();
  });

  test.afterEach(async () => {
    await server.close();
  });

  test('the fixture page gets the stub answer and the server counts no beacon', async ({
    page,
  }) => {
    expect(await beaconStatus(page, server.origin)).toBe(VITALS_STUB_STATUS);
    expect(server.beacons()).toBe(0);
  });

  test('a context the test opens with newContext gets the stub answer and the server counts no beacon', async ({
    browser,
  }) => {
    const status = await withContext(browser, {}, async (context) =>
      beaconStatus(await context.newPage(), server.origin),
    );
    expect(status).toBe(VITALS_STUB_STATUS);
    expect(server.beacons()).toBe(0);
  });

  test('a page the test opens with newPage gets the stub answer and the server counts no beacon', async ({
    browser,
  }) => {
    const page = await browser.newPage();
    try {
      expect(await beaconStatus(page, server.origin)).toBe(VITALS_STUB_STATUS);
    } finally {
      await page.close();
    }
    expect(server.beacons()).toBe(0);
  });

  test('with the routes of the context removed the beacon reaches the counting server once', async ({
    browser,
  }) => {
    const status = await withContext(browser, {}, async (context) => {
      await context.unrouteAll();
      return beaconStatus(await context.newPage(), server.origin);
    });
    expect(status).toBe(COUNTER_STATUS);
    expect(server.beacons()).toBe(1);
  });

  test('a catch-all route added after the stub hands the beacon on to it and still rewrites the document', async ({
    browser,
  }) => {
    const seen = await withContext(browser, {}, async (context) => {
      await holdBoundaries(context);
      const page = await context.newPage();
      const status = await beaconStatus(page, server.origin);
      return { status, marker: await page.locator('#marker').textContent() };
    });
    expect(seen).toEqual({ status: VITALS_STUB_STATUS, marker: HELD_MARKER });
    expect(server.beacons()).toBe(0);
  });

  test('a page route for the beacon wins over the catch-all and the stub', async ({ browser }) => {
    const seen = await withContext(browser, {}, async (context) => {
      await holdBoundaries(context);
      const page = await context.newPage();
      await page.route(`**${VITALS_PATH}`, (route) =>
        route.fulfill({ status: PAGE_OVERRIDE_STATUS }),
      );
      const status = await beaconStatus(page, server.origin);
      return { status, marker: await page.locator('#marker').textContent() };
    });
    expect(seen).toEqual({ status: PAGE_OVERRIDE_STATUS, marker: HELD_MARKER });
    expect(server.beacons()).toBe(0);
  });

  test('a context whose test body throws is closed with its routes', async ({ browser }) => {
    let closed = 0;
    await expect(
      withContext(browser, {}, async (context) => {
        context.on('close', () => {
          closed += 1;
        });
        await holdBoundaries(context);
        throw new Error(THROWN);
      }),
    ).rejects.toThrow(THROWN);
    expect(closed, 'a failed measurement closes the context it opened').toBe(1);
  });
});
