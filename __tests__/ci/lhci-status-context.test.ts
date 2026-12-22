import { spawn, spawnSync } from 'node:child_process';
import { copyFileSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { createServer, type Server } from 'node:http';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, describe, expect, it } from 'vitest';
import { parse } from 'yaml';

const ROOT = process.cwd();
const SUBPROCESS_TEST_TIMEOUT_MS = 90_000;
const LOOPBACK = '127.0.0.1';
const SUFFIX_VARIABLE = 'LHCI_GITHUB_STATUS_CONTEXT_SUFFIX';
const REPOSITORY = 'owner/portfolio';
const COMMIT = '0123456789abcdef0123456789abcdef01234567';
const FAKE_TOKEN = 'fake-token-for-the-local-mock';
const FAILING_PATH = '/cv';
const CREATED = 201;
const LEGS = [
  { id: 'performance-desktop', command: 'pnpm lhci', suffix: '-desktop' },
  { id: 'performance-mobile', command: 'pnpm lhci:mobile', suffix: '-mobile' },
] as const;

interface Job {
  env?: Record<string, string>;
  steps?: Array<{ run?: string }>;
}

interface PostedStatus {
  path: string;
  authorization: string | undefined;
  body: { state: string; context: string; description: string; target_url: string };
}

const workflow = parse(readFileSync(join(ROOT, '.github', 'workflows', 'ci.yml'), 'utf8')) as {
  jobs: Record<string, Job>;
};
const scripts = JSON.parse(readFileSync(join(ROOT, 'package.json'), 'utf8')).scripts as Record<
  string,
  string
>;
const lhciBin = join(ROOT, 'node_modules', '@lhci', 'cli', 'src', 'cli.js');

const legRunning = (command: string): string => {
  const job = Object.entries(workflow.jobs).find(([, candidate]) =>
    candidate.steps?.some((step) => step.run?.trim() === command),
  );
  if (!job) throw new Error(`no ci.yml job runs ${command}`);
  return job[0];
};

const configOf = (command: string): string => {
  const script = scripts[command.replace('pnpm ', '')] ?? '';
  return join(ROOT, /--config=(\S+)/.exec(script)?.[1] ?? 'lighthouserc.json');
};

const collectedUrls = (configPath: string): string[] =>
  JSON.parse(readFileSync(configPath, 'utf8')).ci.collect.url;

const servers: Server[] = [];
const workDirs: string[] = [];

afterEach(async () => {
  await Promise.all(
    servers.splice(0).map((server) => new Promise((resolve) => server.close(resolve))),
  );
  for (const dir of workDirs.splice(0)) rmSync(dir, { recursive: true, force: true });
});

async function listen(server: Server): Promise<number> {
  servers.push(server);
  await new Promise<void>((resolve) => server.listen(0, LOOPBACK, resolve));
  const address = server.address();
  return typeof address === 'object' && address ? address.port : 0;
}

async function deadPort(): Promise<number> {
  const server = createServer();
  const port = await listen(server);
  await new Promise((resolve) => server.close(resolve));
  servers.pop();
  return port;
}

async function startGitHubMock(posted: PostedStatus[]): Promise<number> {
  return listen(
    createServer((request, response) => {
      const chunks: Buffer[] = [];
      request.on('data', (chunk: Buffer) => chunks.push(chunk));
      request.on('end', () => {
        posted.push({
          path: request.url ?? '',
          authorization: request.headers.authorization,
          body: JSON.parse(Buffer.concat(chunks).toString('utf8')),
        });
        response.writeHead(CREATED, { 'content-type': 'application/json' });
        response.end('{}');
      });
    }),
  );
}

function prepareWorkDir(urls: string[]): string {
  const dir = mkdtempSync(join(tmpdir(), 'lhci-status-context-'));
  workDirs.push(dir);
  mkdirSync(join(dir, '.lighthouseci'));
  const results = urls.map((url) => ({
    url,
    name: 'categories',
    level: 'error',
    passed: new URL(url).pathname !== FAILING_PATH,
    auditId: 'categories:performance',
    auditProperty: 'performance',
    operator: '>=',
    expected: 0.9,
    actual: new URL(url).pathname === FAILING_PATH ? 0.5 : 1,
    values: [1],
  }));
  writeFileSync(join(dir, '.lighthouseci', 'assertion-results.json'), JSON.stringify(results));
  return dir;
}

interface UploadRun {
  exit: number | null;
  output: string;
}

function runUpload(cwd: string, config: string, env: Record<string, string>): Promise<UploadRun> {
  return new Promise((resolve) => {
    const child = spawn(
      process.execPath,
      [lhciBin, 'upload', `--config=${config}`, '--uploadUrlMap=false'],
      { cwd, env: { NODE_ENV: 'test', PATH: process.env.PATH ?? '', ...env } },
    );
    let output = '';
    child.stdout.on('data', (chunk: Buffer) => {
      output += chunk.toString('utf8');
    });
    child.stderr.on('data', (chunk: Buffer) => {
      output += chunk.toString('utf8');
    });
    child.on('close', (exit) => resolve({ exit, output }));
  });
}

function partOf(source: string, part: string): string {
  const dir = mkdtempSync(join(tmpdir(), 'lhci-status-part-'));
  workDirs.push(dir);
  const config = join(dir, 'lighthouserc.json');
  copyFileSync(source, config);
  const script = join(ROOT, 'scripts', 'ci', 'lighthouse-part.ts');
  const selected = spawnSync(process.execPath, [script, config, part], { encoding: 'utf8' });
  if (selected.status !== 0) throw new Error(selected.stderr);
  return config;
}

async function postedBy(
  leg: (typeof LEGS)[number],
  legEnv: Record<string, string>,
  config = configOf(leg.command),
): Promise<{ posted: PostedStatus[]; urls: string[]; run: UploadRun }> {
  const urls = collectedUrls(config);
  const posted: PostedStatus[] = [];
  const githubPort = await startGitHubMock(posted);
  const proxyPort = await deadPort();
  const run = await runUpload(prepareWorkDir(urls), config, {
    ...legEnv,
    LHCI_GITHUB_TOKEN: FAKE_TOKEN,
    LHCI_GITHUB_API_HOST: `http://${LOOPBACK}:${githubPort}`,
    LHCI_BUILD_CONTEXT__CURRENT_HASH: COMMIT,
    LHCI_BUILD_CONTEXT__GITHUB_REPO_SLUG: REPOSITORY,
    HTTPS_PROXY: `http://${LOOPBACK}:${proxyPort}`,
    NO_PROXY: LOOPBACK,
  });
  return { posted, urls, run };
}

const suffixEnvOf = (id: string): Record<string, string> => {
  const suffix = workflow.jobs[id]?.env?.[SUFFIX_VARIABLE];
  return suffix === undefined ? {} : { [SUFFIX_VARIABLE]: suffix };
};

describe('the performance legs map to the commands and suffixes this test drives', () => {
  it.each(LEGS)('$id runs $command under the suffix $suffix', ({ id, command, suffix }) => {
    expect(legRunning(command)).toBe(id);
    expect(workflow.jobs[id]?.env?.[SUFFIX_VARIABLE]).toBe(suffix);
  });
});

describe('lhci upload posts the commit status of each performance leg', {
  timeout: SUBPROCESS_TEST_TIMEOUT_MS,
}, () => {
  it.each(LEGS)(
    '$id posts every URL under lhci$suffix/url with the token and the commit',
    async (leg) => {
      const { posted, urls, run } = await postedBy(leg, suffixEnvOf(leg.id));
      expect(run.exit, run.output).toBe(0);
      const expected = urls.map((url) => `lhci${leg.suffix}/url${new URL(url).pathname}`);
      expect(posted.map((status) => status.body.context).sort()).toEqual(expected.sort());
      for (const status of posted) {
        expect(status.path).toBe(`/repos/${REPOSITORY}/statuses/${COMMIT}`);
        expect(status.authorization).toBe(`token ${FAKE_TOKEN}`);
      }
      const failing = posted.filter((status) => status.body.state === 'failure');
      expect(failing.map((status) => status.body.context)).toEqual([
        `lhci${leg.suffix}/url${FAILING_PATH}`,
      ]);
    },
  );

  it.each(LEGS)('$id parts post disjoint contexts that add up to the whole leg', async (leg) => {
    const runs = await Promise.all(
      ['1/2', '2/2'].map((part) =>
        postedBy(leg, suffixEnvOf(leg.id), partOf(configOf(leg.command), part)),
      ),
    );
    const contexts = runs.flatMap(({ posted }) => posted.map((status) => status.body.context));
    const whole = collectedUrls(configOf(leg.command)).map(
      (url) => `lhci${leg.suffix}/url${new URL(url).pathname}`,
    );
    expect(contexts.sort()).toEqual(whole.sort());
    expect(new Set(contexts).size).toBe(contexts.length);
  });

  it('gives the two legs no context in common', async () => {
    const [desktop, mobile] = await Promise.all(
      LEGS.map((leg) => postedBy(leg, suffixEnvOf(leg.id))),
    );
    const desktopContexts = new Set(desktop?.posted.map((status) => status.body.context));
    const mobileContexts = (mobile?.posted ?? []).map((status) => status.body.context);
    expect(desktopContexts.size).toBeGreaterThan(0);
    expect(mobileContexts.length).toBe(desktopContexts.size);
    expect(mobileContexts.filter((context) => desktopContexts.has(context))).toEqual([]);
  });

  it('collides on every context when a leg loses its suffix, so the check can tell', async () => {
    const [desktop, mobile] = await Promise.all(LEGS.map((leg) => postedBy(leg, {})));
    const desktopContexts = new Set(desktop?.posted.map((status) => status.body.context));
    const shared = (mobile?.posted ?? []).filter((status) =>
      desktopContexts.has(status.body.context),
    );
    expect(desktopContexts.size).toBeGreaterThan(0);
    expect(shared.length).toBe(desktopContexts.size);
  });
});
