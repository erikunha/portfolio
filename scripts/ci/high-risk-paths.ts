import { readFileSync } from 'node:fs';
import { isMain } from '../lib/is-main.ts';

const STDIN_FD = 0;
const LINE_BREAK = /\r?\n/;
const OUTPUT_SEPARATOR = '\n';

export const HIGH_RISK_PREFIXES: readonly string[] = [
  'app/api/',
  'lib/server/',
  'features/ask/server/',
  'features/ask/wire/',
  'lib/agent/',
  'features/contact/server/',
  'features/contact/model/',
  '.github/workflows/',
  '.github/codeql/',
  '.husky/',
  '.semgrep/',
];

export const HIGH_RISK_FILES: readonly string[] = [
  'next.config.ts',
  'vercel.json',
  'lib/rate-limit/rate-limit.ts',
  'evals/ask/budget-store.ts',
  'scripts/ci/ai-eval-markers.sh',
  'lib/redis/redis.ts',
  'lib/env.ts',
  'lib/format/ask-fact-format.ts',
  'lib/format/education-format.ts',
  'lib/format/employment-format.ts',
  'features/ask/ui/conversation.client.ts',
  'features/ask/ui/forget-request.client.ts',
  'lib/server/ip-hash.ts',
  '.env.example',
  '.gitleaks.toml',
  '.semgrepignore',
  '.npmrc',
  'pnpm-workspace.yaml',
  '.github/CODEOWNERS',
  '.github/dependabot.yml',
  'package.json',
  'pnpm-lock.yaml',
  'dependency-vetting.json',
];

function isHighRiskFile(file: string): boolean {
  return (
    HIGH_RISK_FILES.includes(file) || HIGH_RISK_PREFIXES.some((prefix) => file.startsWith(prefix))
  );
}

export function highRiskFiles(files: readonly string[]): string[] {
  return files.filter(isHighRiskFile);
}

export function isHighRisk(files: readonly string[]): boolean {
  return files.some(isHighRiskFile);
}

export function parseFileList(text: string): string[] {
  return text
    .split(LINE_BREAK)
    .map((line) => line.trim())
    .filter((line) => line.length > 0);
}

function main(): void {
  const matched = highRiskFiles(parseFileList(readFileSync(STDIN_FD, 'utf8')));
  if (matched.length > 0) process.stdout.write(`${matched.join(OUTPUT_SEPARATOR)}\n`);
}

if (isMain(import.meta.url)) main();
