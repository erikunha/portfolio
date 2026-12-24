import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';

const CLAUDE_MERGE_ROUTES = ['Bash(gh pr merge:*)', 'mcp__github__merge_pull_request'];
const CODEX_MERGE_RULE =
  /prefix_rule\(\s*pattern = \["gh", "pr", "merge"\],\s*decision = "(?:prompt|forbidden)"/;

describe('agent merge lock', () => {
  it('makes Claude Code ask the owner before each merge route', () => {
    const settings = JSON.parse(readFileSync('.claude/settings.json', 'utf8')) as {
      permissions: { ask?: string[] };
    };
    expect(settings.permissions.ask).toEqual(expect.arrayContaining(CLAUDE_MERGE_ROUTES));
  });

  it('makes Codex ask the owner before gh pr merge', () => {
    expect(readFileSync('.codex/rules/merge.rules', 'utf8')).toMatch(CODEX_MERGE_RULE);
  });
});
