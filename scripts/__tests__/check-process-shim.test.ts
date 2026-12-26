import { spawnSync } from 'node:child_process';
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';

const SUBPROCESS_TEST_TIMEOUT_MS = 60_000;
const SCRIPT = join(process.cwd(), 'scripts/gates/check-process-shim.ts');
const TSX = join(process.cwd(), 'node_modules/.bin/tsx');
const CHUNK_DIR_REL = '.next/static/chunks';
const UNREADABLE_EXIT_CODE = 2;
const SHIM = '85407,(e,t,r)=>{t.exports={env:{}}}';

let dir: string;

const run = () => spawnSync(TSX, [SCRIPT], { cwd: dir, encoding: 'utf8' });

const writeChunk = (name: string, ...modules: string[]) =>
  writeFileSync(
    join(dir, CHUNK_DIR_REL, name),
    `(globalThis.TURBOPACK||(globalThis.TURBOPACK=[])).push(["object"==typeof document?document.currentScript:void 0,${modules.join(',')}]);`,
  );

const reader = (body: string) => `48818,e=>{${body}}`;

beforeEach(() => {
  dir = mkdtempSync(join(tmpdir(), 'process-shim-'));
  mkdirSync(join(dir, CHUNK_DIR_REL), { recursive: true });
});
afterEach(() => {
  rmSync(dir, { recursive: true, force: true });
});

describe('check-process-shim.ts', { timeout: SUBPROCESS_TEST_TIMEOUT_MS }, () => {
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
    [
      'a local that reuses the name in another scope',
      'var t=e.i(85407);return[t.default.env,function(t){return t.default.nextTick}]',
    ],
  ])('passes %s', (_form, body) => {
    writeChunk('shim.js', SHIM);
    writeChunk('reader.js', reader(body));

    const res = run();

    expect(res.stdout + res.stderr).toContain('reader.js');
    expect(res.status).toBe(0);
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
  ])('fails on a read of %s and names the chunk', (property, body) => {
    writeChunk('shim.js', SHIM);
    writeChunk('guilty.js', reader(body));

    const res = run();

    expect(res.status).toBe(1);
    expect(res.stderr).toContain(`guilty.js reads ${property}`);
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
