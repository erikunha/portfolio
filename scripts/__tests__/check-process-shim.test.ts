import { spawnSync } from 'node:child_process';
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { delimiter, join } from 'node:path';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { gateCommand } from '@/scripts/gates/manifest';
import {
  isAllowedRead,
  parseChunk,
  shimModuleIds,
  shimReads,
} from '@/scripts/gates/process-shim-reads';

const SUBPROCESS_TEST_TIMEOUT_MS = 60_000;
const SCRIPT = join(process.cwd(), 'scripts/gates/check-process-shim.ts');
const TSX = join(process.cwd(), 'node_modules/.bin/tsx');
const CHUNK_DIR_REL = '.next/static/chunks';
const UNREADABLE_EXIT_CODE = 2;
const SHIM = '85407,(e,t,r)=>{t.exports={env:{}}}';
const PNPM_EXEC = /^pnpm exec /;
const REPOSITORY_SCRIPT = /(?<=^| )scripts\//g;

let dir: string;

const run = () => spawnSync(TSX, [SCRIPT], { cwd: dir, encoding: 'utf8' });

const runDeclaredCommand = () => {
  const line = gateCommand('process-shim')
    .replace(PNPM_EXEC, '')
    .replace(REPOSITORY_SCRIPT, `'${process.cwd()}'/scripts/`);
  const path = [join(process.cwd(), 'node_modules/.bin'), process.env.PATH].join(delimiter);
  return spawnSync(line, {
    shell: true,
    cwd: dir,
    encoding: 'utf8',
    env: { ...process.env, PATH: path, TSX_TSCONFIG_PATH: join(process.cwd(), 'tsconfig.json') },
  });
};

const chunkText = (...modules: string[]) =>
  `(globalThis.TURBOPACK||(globalThis.TURBOPACK=[])).push(["object"==typeof document?document.currentScript:void 0,${modules.join(',')}]);`;

const writeChunk = (name: string, ...modules: string[]) =>
  writeFileSync(join(dir, CHUNK_DIR_REL, name), chunkText(...modules));

const reader = (body: string) => `48818,e=>{${body}}`;

const shimIds = (module: string) => shimModuleIds([parseChunk('shim.js', chunkText(module))]);

const readsOf = (body: string) =>
  shimReads(parseChunk('reader.js', chunkText(reader(body))), shimIds(SHIM));

beforeEach(() => {
  dir = mkdtempSync(join(tmpdir(), 'process-shim-'));
  mkdirSync(join(dir, CHUNK_DIR_REL), { recursive: true });
});
afterEach(() => {
  rmSync(dir, { recursive: true, force: true });
});

describe('the reads of the process shim in a built chunk', () => {
  it.each([
    ['a free process.env', 'var t=e.i(85407);return void 0!==t.default&&t.default.env.A'],
    [
      'a guarded process.emit',
      'var l=e.i(85407);"object"==typeof l.default&&"function"==typeof l.default.emit&&l.default.emit("x")',
    ],
    ['a require', 'let o=e.r(85407);return o.env.A'],
    ['an inline require', 'return e.r(85407).env.A'],
    ['a named import', 'var t=e.i(85407);return t.env.A'],
    ['a destructured env', 'let{env:n}=e.r(85407);return n.A'],
    ['a parameter reused to hold env', 'return function(n){return(n=e.r(85407)).env}'],
    ['an env read off an assignment', 'var n;return(n=e.r(85407)).env.A'],
    ['a chained assignment that only reads env', 'var n,t;n=t=e.r(85407);return[n.env,t.env]'],
    [
      'the emit React writes, behind its typeof test',
      'var l=e.i(85407);if("object"==typeof l.default&&"function"==typeof l.default.emit)return void l.default.emit("x",f)',
    ],
    [
      'an emit behind a conditional',
      'var t=e.r(85407);return"function"==typeof t.emit?t.emit("x"):null',
    ],
    [
      'a local that reuses the name in another scope',
      'var t=e.i(85407);return[t.default.env,function(t){return t.default.nextTick}]',
    ],
  ])('allows %s', (_form, body) => {
    const reads = readsOf(body);

    expect(reads.length).toBeGreaterThan(0);
    expect(reads.filter((read) => !isAllowedRead(read))).toEqual([]);
  });

  it.each([
    ['nextTick', 'var t=e.i(85407);t.default.nextTick(f)'],
    ['on', 'var t=e.i(85407);t.default?.on("x",f)'],
    ['cwd', 'var t=e.i(85407);return t.cwd()'],
    ['version', 'let o=e.r(85407);return o.version'],
    ['versions', 'return e.r(85407).versions.node'],
    ['browser', 'let{browser:i}=e.r(85407);return i'],
    ['platform', 'var t=e.i(85407);let{platform:n}=t.default;return n'],
    ['title', 'var t;t=e.i(85407);return t.default["title"]'],
    ['a computed property', 'var t=e.i(85407);return t.default[f]'],
    ['the whole object', 'var t=e.i(85407);f(t.default)'],
    ['the whole object', 'var t=e.i(85407);return{process:t.default}'],
    ['the whole object', 'var t=e.i(85407);return t.default||f'],
    ['the whole object', 'e.v(e.r(85407))'],
    ['a call the gate cannot follow', 'return e.A(85407)'],
    ['nextTick', 'var n;(n=e.r(85407)).nextTick(f)'],
    ['title', 'var t;if((t=e.r(85407)).title)f()'],
    ['cwd', 'var n,t;n=t=e.r(85407);n.cwd()'],
    ['the whole object', 'var t;return t=e.r(85407)'],
    ['nextTick', 'var t;(f(),t=e.r(85407)).nextTick()'],
    ['on', 'var t=e.r(85407);(f?t:g).on()'],
    ['on', 'var t=e.r(85407);(t||g).on()'],
    ['on', '(g||e.r(85407)).on()'],
    ['on', 'var t=e.r(85407);(f&&t).on()'],
    ['on', '(f??e.r(85407)).on()'],
    ['on', 'var t;(t??=e.r(85407)).on()'],
    ['the whole object', 'var t;f(t=e.r(85407))'],
    ['the whole object', 'return f?e.r(85407):g'],
    ['the whole object', 'p=e.r(85407);p.env'],
    ['emit without a typeof test', 'var t=e.i(85407);t.default.emit("warning")'],
    ['emit without a typeof test', 'var t=e.i(85407);"function"==typeof g&&t.default.emit("x")'],
    ['emit without a typeof test', 'var t=e.i(85407);var n=t.default.emit;n("x")'],
    [
      'emit without a typeof test',
      'var t=e.i(85407);if("function"==typeof t.default.emit||f)t.default.emit("x")',
    ],
    [
      'emit without a typeof test',
      'var t=e.i(85407);if("function"==typeof t.default.emit)f();else t.default.emit("x")',
    ],
  ])('refuses a read of %s', (property, body) => {
    const refused = readsOf(body).filter((read) => !isAllowedRead(read));

    expect(refused.map((read) => read.property)).toContain(property);
  });

  it.each([
    ['a concise arrow', '85407,(e,t,r)=>t.exports={env:{}}'],
    ['a function', '85407,function(e,t,r){t.exports={env:{}}}'],
    ['a quoted key', '85407,(e,t,r)=>{t.exports={"env":{}}}'],
    ['a strict function', '85407,(e,t,r)=>{"use strict";t.exports={env:{}}}'],
    ['an exponent id', '6e4,(e,t,r)=>{t.exports={env:{}}}'],
  ])('finds the shim written with %s', (_form, shim) => {
    expect([...shimIds(shim)]).toEqual([shim.startsWith('6e4') ? '60000' : '85407']);
  });
});

describe('check-process-shim.ts', { timeout: SUBPROCESS_TEST_TIMEOUT_MS }, () => {
  it('passes allowed reads and lists each chunk that makes one', () => {
    writeChunk('shim.js', SHIM);
    writeChunk('reader.js', reader('var t=e.i(85407);return t.default.env.A'));

    const res = run();

    expect(res.status).toBe(0);
    expect(res.stdout).toContain('reader.js: env');
  });

  it('fails a seeded read through the command the manifest declares', () => {
    writeChunk('shim.js', SHIM);
    writeChunk('reader.js', reader('var t=e.i(85407);return t.default.env.A'));
    expect(runDeclaredCommand().status).toBe(0);

    writeChunk('guilty.js', reader('var t=e.i(85407);t.default.nextTick(f)'));
    const res = runDeclaredCommand();

    expect(res.status).toBe(1);
    expect(res.stderr).toContain('guilty.js reads nextTick');
  });

  it('names the files to look at and the remediation when it finds no shim', () => {
    writeChunk('other.js', '85407,(e,t,r)=>{t.exports=Object.freeze({env:{}})}');

    const res = run();

    expect(res.status).toBe(1);
    expect(res.stderr).toContain('lib/dom/process-shim.cjs');
    expect(res.stderr).toContain('.next/static/chunks/other.js');
    expect(res.stderr).toContain('next.config.ts');
  });

  it('fails when no chunk holds the shim', () => {
    writeChunk('reader.js', reader('var t=e.i(85407);return t.default.env'));

    const res = run();

    expect(res.status).toBe(1);
    expect(res.stderr).toContain('no chunk holds the process shim');
  });

  it('fails when the shim has no reader', () => {
    writeChunk('shim.js', SHIM);

    const res = run();

    expect(res.status).toBe(1);
    expect(res.stderr).toContain('no chunk reads the process shim');
  });

  it('exits with the read failure code when there is no build', () => {
    rmSync(join(dir, CHUNK_DIR_REL), { recursive: true });

    expect(run().status).toBe(UNREADABLE_EXIT_CODE);
  });
});
