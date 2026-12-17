import { readFileSync } from 'node:fs';
import path from 'node:path';
import { listStylesheets } from '@/scripts/lib/css-files';

const REPO_ROOT = path.resolve(__dirname, '../..');
const COMMENT = /\/\*[\s\S]*?\*\//g;

export interface Stylesheet {
  file: string;
  source: string;
}

export interface ReadStylesheetsOptions {
  stripComments?: boolean;
}

export function readStylesheets(
  root: string = REPO_ROOT,
  options: ReadStylesheetsOptions = {},
): Stylesheet[] {
  return listStylesheets(root).map((file) => {
    // behavioral-test-allow: reads the shipped stylesheets; jsdom cannot evaluate CSS cascade or media-query resolution
    const source = readFileSync(path.join(root, file), 'utf8');
    return { file, source: options.stripComments ? source.replace(COMMENT, '') : source };
  });
}
