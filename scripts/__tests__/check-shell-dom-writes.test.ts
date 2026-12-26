import { spawnSync } from 'node:child_process';
import { copyFileSync, mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { afterEach, describe, expect, it } from 'vitest';
import { runGate } from '@/__tests__/helpers/gate-command';

const SUBPROCESS_TEST_TIMEOUT_MS = 60_000;
const SHELL_DIR = 'features/ask/ui/InteractiveShell';
const PLACEHOLDER = `${SHELL_DIR}/AnimatedPlaceholder.client.tsx`;
const TYPED_ANSWER = `${SHELL_DIR}/TypedAnswerLine.client.tsx`;

const SCRIPT = path.resolve('scripts/gates/check-shell-dom-writes.ts');
const WALK_HELPER = path.resolve('scripts/lib/walk.ts');
const roots: string[] = [];

function tree(files: Record<string, string>): string {
  const root = mkdtempSync(path.join(tmpdir(), 'shell-dom-writes-'));
  roots.push(root);
  mkdirSync(path.join(root, 'scripts/gates'), { recursive: true });
  mkdirSync(path.join(root, 'scripts/lib'), { recursive: true });
  copyFileSync(WALK_HELPER, path.join(root, 'scripts/lib/walk.ts'));
  copyFileSync(SCRIPT, path.join(root, 'scripts/gates/check-shell-dom-writes.ts'));
  mkdirSync(path.join(root, SHELL_DIR), { recursive: true });
  for (const [rel, source] of Object.entries(files)) {
    const file = path.join(root, rel);
    mkdirSync(path.dirname(file), { recursive: true });
    writeFileSync(file, source);
  }
  return root;
}

function run(files: Record<string, string>) {
  const script = path.join(tree(files), 'scripts/gates/check-shell-dom-writes.ts');
  return spawnSync('node', [script], { encoding: 'utf-8' });
}

afterEach(() => {
  for (const root of roots.splice(0)) rmSync(root, { recursive: true, force: true });
});

describe('check-shell-dom-writes', { timeout: SUBPROCESS_TEST_TIMEOUT_MS }, () => {
  it('passes a shell source that only renders through React', () => {
    const result = run({
      [`${SHELL_DIR}/Clean.tsx`]: 'export const Clean = () => <p>{"x"}</p>;\n',
    });
    expect(result.status).toBe(0);
  });

  it.each([
    ['document.createElement', 'const el = document.createElement("p");\n'],
    ['appendChild', 'host.appendChild(node);\n'],
    ['insertAdjacentHTML', 'host.insertAdjacentHTML("beforeend", html);\n'],
    ['textContent assignment', 'node.textContent = text;\n'],
    ['textContent append', 'node.textContent += text;\n'],
    ['innerHTML assignment', 'node.innerHTML = html;\n'],
    ['outerHTML assignment', 'node.outerHTML = html;\n'],
    ['setHTMLUnsafe', 'node.setHTMLUnsafe(html);\n'],
    ['nodeValue assignment', 'text.nodeValue = value;\n'],
    ['replaceChildren', 'host.replaceChildren(node);\n'],
    ['replaceWith', 'node.replaceWith(other);\n'],
    ['insertBefore', 'host.insertBefore(node, other);\n'],
    ['appendData', 'text.appendData(value);\n'],
  ])('fails a shell source with %s', (_name, line) => {
    const rel = `${SHELL_DIR}/Bad.ts`;
    const result = run({ [rel]: line });
    expect(result.status).toBe(1);
    expect(result.stderr).toContain(rel);
  });

  it('does not flag a read of textContent or an equality comparison', () => {
    const result = run({
      [`${SHELL_DIR}/Reads.ts`]:
        'export const same = (n: Element) => n.textContent === "a" && n.innerHTML == "b";\nexport const read = (n: Element) => n.textContent;\n',
    });
    expect(result.status).toBe(0);
  });

  it('ignores test files', () => {
    const result = run({
      [`${SHELL_DIR}/Thing.test.tsx`]: 'document.createElement("p");\n',
    });
    expect(result.status).toBe(0);
  });

  it.each([
    ['placeholder', PLACEHOLDER],
    ['answer', TYPED_ANSWER],
  ])(
    'allows the %s typewriter to write text and fails the same source elsewhere',
    (_name, file) => {
      const source = 'typed.textContent = text;\nhost.replaceChildren(typed);\n';
      expect(run({ [file]: source }).status).toBe(0);
      const other = `${SHELL_DIR}/Other.client.tsx`;
      const result = run({ [other]: source });
      expect(result.status).toBe(1);
      expect(result.stderr).toContain(other);
    },
  );

  it.each([
    ['innerHTML assignment', 'typed.innerHTML = answer;\n'],
    ['outerHTML assignment', 'typed.outerHTML = answer;\n'],
    ['insertAdjacentHTML', 'typed.insertAdjacentHTML("beforeend", answer);\n'],
    ['setHTMLUnsafe', 'typed.setHTMLUnsafe(answer);\n'],
  ])('fails %s in a typewriter too', (name, source) => {
    for (const file of [PLACEHOLDER, TYPED_ANSWER]) {
      const result = run({ [file]: source });
      expect(result.status).toBe(1);
      expect(result.stderr).toContain(`${file}:1: ${name}`);
    }
  });

  it('does not scan outside the shell directory', () => {
    const result = run({ 'components/client/Other/Other.ts': 'node.textContent = "x";\n' });
    expect(result.status).toBe(0);
  });
});

describe('the command the shell DOM writes gate runs', {
  timeout: SUBPROCESS_TEST_TIMEOUT_MS,
}, () => {
  const gate = (source: string) =>
    runGate('check:shell-dom-writes', {
      cwd: tree({ [`${SHELL_DIR}/Seed.tsx`]: source }),
      inTree: true,
    });

  it('exits 1 on a direct DOM write', () => {
    const { status, output } = gate('const el = document.createElement("p");\n');

    expect(status).toBe(1);
    expect(output).toContain('Seed.tsx');
  });

  it('exits 0 on a shell that renders through React', () => {
    expect(gate('export const Clean = () => <p>x</p>;\n').status).toBe(0);
  });
});
