import { readFileSync, writeFileSync } from 'node:fs';
import { isMain } from '../lib/is-main.ts';

const PART = /^([1-9]\d*)\/([1-9]\d*)$/;

interface LighthouseConfig {
  ci: { collect: { url: string[] } };
}

function parsePart(value: string): { index: number; total: number } {
  const match = PART.exec(value);
  const index = Number(match?.[1]);
  const total = Number(match?.[2]);
  if (!match || index > total) {
    throw new Error(`part must be i/n with 1 <= i <= n, got "${value}"`);
  }
  return { index, total };
}

function selectPart(path: string, value: string): void {
  const { index, total } = parsePart(value);
  const config = JSON.parse(readFileSync(path, 'utf8')) as LighthouseConfig;
  const urls = config.ci.collect.url.filter((_, position) => position % total === index - 1);
  if (urls.length === 0) throw new Error(`part ${value} of ${path} has no URL to collect`);
  config.ci.collect.url = urls;
  writeFileSync(path, `${JSON.stringify(config, null, 2)}\n`);
  process.stdout.write(`${path} part ${value}\n${urls.join('\n')}\n`);
}

if (isMain(import.meta.url)) {
  const [path = '', value = ''] = process.argv.slice(2);
  try {
    selectPart(path, value);
  } catch (error) {
    process.stderr.write(`${error instanceof Error ? error.message : String(error)}\n`);
    process.exitCode = 1;
  }
}
