import { spawnSync } from 'node:child_process';
import { chmodSync, readFileSync, writeFileSync } from 'node:fs';
import { delimiter, join } from 'node:path';
import { pathToFileURL } from 'node:url';
import { gateCommand } from '@/scripts/gates/manifest';
import { inheritedEnvWithIsolatedGit } from './hermetic-git';

const ROOT = process.cwd();
const BYTES_PER_KIB = 1024;
const OUTPUT_LIMIT_MIB = 64;
const OUTPUT_LIMIT = OUTPUT_LIMIT_MIB * BYTES_PER_KIB * BYTES_PER_KIB;
const EXECUTABLE = 0o755;
const PACKAGE_SCRIPT = /^pnpm ([\w:-]+)$/;
const PNPM_EXEC = /^pnpm exec /;
const REPOSITORY_SCRIPT = /(?<=^| )scripts\//g;

export interface GateRunOptions {
  cwd: string;
  args?: readonly string[];
  env?: Record<string, string>;
  binaries?: string;
  inTree?: boolean;
}

function packageScript(name: string): string {
  const { scripts } = JSON.parse(readFileSync(join(ROOT, 'package.json'), 'utf8')) as {
    scripts: Record<string, string>;
  };
  const line = scripts[name];
  if (line === undefined) throw new Error(`package.json has no script ${name}`);
  return line;
}

const fromRepository = (line: string): string =>
  line.replace(REPOSITORY_SCRIPT, `'${ROOT}'/scripts/`);

export const scriptLine = (name: string): string => fromRepository(packageScript(name));

function declaredLine(id: string): string {
  const command = gateCommand(id);
  const name = PACKAGE_SCRIPT.exec(command)?.[1];
  return name === undefined ? command.replace(PNPM_EXEC, '') : packageScript(name);
}

export const gateLine = (id: string): string => fromRepository(declaredLine(id));

export function gateEnv({ env = {}, binaries }: Omit<GateRunOptions, 'cwd'>): NodeJS.ProcessEnv {
  const path = [binaries, join(ROOT, 'node_modules', '.bin'), process.env.PATH]
    .filter((entry) => entry !== undefined)
    .join(delimiter);
  return inheritedEnvWithIsolatedGit({
    PATH: path,
    TSX_TSCONFIG_PATH: join(ROOT, 'tsconfig.json'),
    GITHUB_ACTIONS: '',
    ...env,
  });
}

export function runLine(line: string, options: GateRunOptions) {
  const { status, stdout, stderr } = spawnSync([line, ...(options.args ?? [])].join(' '), {
    shell: true,
    cwd: options.cwd,
    env: gateEnv(options),
    encoding: 'utf8',
    maxBuffer: OUTPUT_LIMIT,
  });
  return { status, output: `${stdout}${stderr}` };
}

export const runGate = (id: string, options: GateRunOptions) =>
  runLine(options.inTree ? declaredLine(id) : gateLine(id), options);

export function fakeBinary(directory: string, name: string, body: string): string {
  const path = join(directory, name);
  writeFileSync(path, `#!${process.execPath}\n${body}`);
  chmodSync(path, EXECUTABLE);
  return path;
}

export function answeringFetch(directory: string, answers: Record<string, unknown>): string {
  const preload = join(directory, 'answering-fetch.mjs');
  writeFileSync(
    preload,
    `const answers = new Map(Object.entries(${JSON.stringify(answers)}));
globalThis.fetch = async (url) => {
  const found = answers.get(String(url));
  return found === undefined
    ? new Response('', { status: 404 })
    : Response.json(found);
};
`,
  );
  return `--import=${pathToFileURL(preload).href}`;
}
