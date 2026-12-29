import { execFileSync } from 'node:child_process';
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { pathToFileURL } from 'node:url';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { hermeticEnv } from '@/__tests__/helpers/hermetic-git';

const SUBPROCESS_TEST_TIMEOUT_MS = 60_000;
const moduleUrl = pathToFileURL(join(process.cwd(), 'scripts/lib/staged-tree.ts')).href;
const file = ' leading space.txt';
let root: string;
let env: NodeJS.ProcessEnv;

function git(...args: string[]) {
  return execFileSync('git', args, { cwd: root, env, encoding: 'utf8' }).trim();
}

function stage(content: string) {
  writeFileSync(join(root, file), content);
  git('add', '--', file);
}

function run(callback: string) {
  const script = `
    import { execFileSync } from 'node:child_process';
    import { existsSync, readFileSync, writeFileSync } from 'node:fs';
    import { join } from 'node:path';
    const { withStagedTree } = await import(process.argv[1]);
    const source = process.cwd();
    const git = (cwd, env, ...args) => execFileSync('git', args, { cwd, env, encoding: 'utf8' }).trim();
    let directory;
    try {
      const result = withStagedTree((cwd, env) => {
        directory = cwd;
        const file = process.argv[2];
        ${callback}
      });
      console.log(JSON.stringify({ result, cleaned: !existsSync(directory) }));
    } catch (error) {
      console.log(JSON.stringify({ error: error.message, cleaned: directory && !existsSync(directory) }));
    }
  `;
  const output = execFileSync(
    process.execPath,
    ['--input-type=module', '-e', script, moduleUrl, file],
    {
      cwd: root,
      env,
      encoding: 'utf8',
    },
  );
  return JSON.parse(output);
}

describe('the staged tree', { timeout: SUBPROCESS_TEST_TIMEOUT_MS }, () => {
  beforeEach(() => {
    root = mkdtempSync(join(tmpdir(), 'staged-fixture-'));
    env = hermeticEnv();
    git('init', '--quiet');
    git('config', 'user.name', 'Fixture');
    git('config', 'user.email', 'fixture@example.com');
    mkdirSync(join(root, 'node_modules'));
    writeFileSync(join(root, 'node_modules', 'dependency'), 'installed');
  });

  afterEach(() => rmSync(root, { recursive: true }));

  it('reads the alternate index and isolates Git writes from both source indexes', () => {
    stage('committed');
    git('commit', '--quiet', '-m', 'base');
    const head = git('rev-parse', 'HEAD');
    stage('default index');
    const defaultEnv = env;
    env = {
      ...env,
      GIT_DIR: join(root, '.git'),
      GIT_WORK_TREE: root,
      GIT_INDEX_FILE: join(root, 'alternate'),
    };
    stage('alternate index');
    writeFileSync(join(root, file), 'unstaged');

    expect(
      run(`
    const content = readFileSync(join(cwd, file), 'utf8');
    const head = git(cwd, env, 'rev-parse', 'HEAD');
    const tracked = execFileSync('git', ['ls-files', '-z'], { cwd, env, encoding: 'utf8' });
    const dependency = readFileSync(join(cwd, 'node_modules', 'dependency'), 'utf8');
    const gitVars = Object.keys(env).filter(key => key.startsWith('GIT_'));
    writeFileSync(join(cwd, file), 'local change');
    git(cwd, env, 'add', '--', file);
    return { content, head, tracked, dependency, nodeEnv: env.NODE_ENV,
      index: git(cwd, env, 'show', ':' + file), gitVars };
  `),
    ).toEqual({
      result: {
        content: 'alternate index',
        head,
        tracked: `${file}\0`,
        dependency: 'installed',
        nodeEnv: 'test',
        index: 'local change',
        gitVars: [],
      },
      cleaned: true,
    });
    expect(git('show', `:${file}`)).toBe('alternate index');
    env = defaultEnv;
    expect(git('show', `:${file}`)).toBe('default index');
    expect(readFileSync(join(root, file), 'utf8')).toBe('unstaged');
    expect(existsSync(join(root, 'node_modules', 'dependency'))).toBe(true);
  });

  it('exposes staged files in an unborn repository with no commit', () => {
    stage('first');
    expect(
      run(`
    return { content: readFileSync(join(cwd, file), 'utf8'), refs: git(cwd, env, 'log', '--all', '--oneline') };
  `),
    ).toEqual({ result: { content: 'first', refs: '' }, cleaned: true });
  });

  it('removes the temporary repository and propagates a callback failure', () => {
    stage('first');
    expect(run("throw new Error('test failed')")).toEqual({ error: 'test failed', cleaned: true });
  });

  it.each([
    [
      'index',
      "writeFileSync(join(source, file), 'new'); git(source, process.env, 'add', '--', file)",
    ],
    ['HEAD', "git(source, process.env, 'commit', '--quiet', '--allow-empty', '-m', 'new')"],
  ])('rejects a result when the source %s changes during the callback', (_, change) => {
    stage('first');
    git('commit', '--quiet', '-m', 'base');
    expect(run(`${change}; return 'stale'`)).toEqual({
      error: expect.stringMatching(/HEAD or staged tree changed/),
      cleaned: true,
    });
  });
});
