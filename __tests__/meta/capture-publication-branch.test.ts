import { execFileSync, spawnSync } from 'node:child_process';
import { existsSync, mkdtempSync, readFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { hermeticEnv } from '../helpers/hermetic-git';

const guide = readFileSync('.agents/skills/visual-baseline-regen/SKILL.md', 'utf8');
const section = guide.split('## 2. Publish the revision for Linux capture')[1]?.split('\n## ')[0];
const commands = Array.from(
  section?.matchAll(/^```sh\n([\s\S]*?)\n```$/gm) ?? [],
  (match) => match[1],
);
const branch = 'fix/component-capture';
const SUBPROCESS_TEST_TIMEOUT_MS = 60_000;

describe.each([false, true])(
  'the capture checkout switches branches during qualification: %s',
  (switched) => {
    it('publishes the qualified capture only from the original feature branch', {
      timeout: SUBPROCESS_TEST_TIMEOUT_MS,
    }, () => {
      const root = mkdtempSync(join(tmpdir(), 'capture-publication-'));
      try {
        const feature = join(root, 'feature');
        const remote = join(root, 'origin.git');
        const dispatch = join(root, 'dispatch.log');
        const env = hermeticEnv({
          TMPDIR: root,
          ORIGINAL_CHECKOUT: feature,
          SWITCH_BRANCH: String(switched),
          DISPATCH_LOG: dispatch,
        });
        const git = (cwd: string, ...args: string[]) =>
          execFileSync('git', args, {
            cwd,
            env,
            encoding: 'utf8',
            stdio: ['ignore', 'pipe', 'pipe'],
          }).trim();
        git(root, 'init', '--bare', remote);
        git(root, 'init', '-b', branch, feature);
        git(
          feature,
          '-c',
          'user.name=Capture Fixture',
          '-c',
          'user.email=capture@example.invalid',
          'commit',
          '--allow-empty',
          '-m',
          'test(capture): qualify the dispatch',
        );
        git(feature, 'remote', 'add', 'origin', remote);
        const sha = git(feature, 'rev-parse', 'HEAD');
        const tools = `
pnpm() {
  if test "$1" = install && test "$2" = --frozen-lockfile && test "$SWITCH_BRANCH" = true; then
    git -C "$ORIGINAL_CHECKOUT" switch -c fix/other-topic
  fi
}
gh() { printf '%s\\n' "$*" >> "$DISPATCH_LOG"; }
`;
        const result = spawnSync('sh', ['-c', [tools, ...commands].join('\n')], {
          cwd: feature,
          env,
          encoding: 'utf8',
        });
        const refs = git(remote, 'for-each-ref', '--format=%(refname) %(objectname)', 'refs/heads');
        const calls = existsSync(dispatch) ? readFileSync(dispatch, 'utf8').trim().split('\n') : [];
        if (switched) {
          expect(git(feature, 'branch', '--show-current')).toBe('fix/other-topic');
          expect(result.status).toBe(1);
          expect(refs).toBe('');
          expect(calls).toEqual([]);
        } else {
          expect(result.status, result.stderr).toBe(0);
          expect(refs).toBe(`refs/heads/${branch} ${sha}`);
          expect(calls).toEqual([
            `workflow run ci.yml --ref ${branch} -f update_visual_baselines=true`,
            `run list --workflow ci.yml --branch ${branch} --event workflow_dispatch --commit ${sha} --json databaseId,headSha,status,conclusion`,
          ]);
        }
      } finally {
        rmSync(root, { recursive: true, force: true });
      }
    });
  },
);
