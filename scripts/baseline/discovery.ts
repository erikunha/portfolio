import { createHash } from 'node:crypto';

const LINE_BREAK = '\n';
const FIELD_SEPARATOR = '\t';
const JSON_INDENT = 2;
const TITLE = /<title>([^<]*)<\/title>/g;
const META_TAG = /<meta\b([^>]*)>/g;
const LINK_TAG = /<link\b([^>]*)>/g;
const JSON_LD = /<script type="application\/ld\+json">([\s\S]*?)<\/script>/g;
const ATTRIBUTE = /([a-zA-Z][\w:-]*)(?:\s*=\s*(?:"([^"]*)"|'([^']*)'))?/g;
const META_KEYS = /^(?:description|og:|twitter:)/;
const LINK_RELS: ReadonlySet<string> = new Set(['canonical', 'alternate']);
const DATA_LINE = /^data:\s?(.*)$/m;
const JSON_START = /^[\s]*[[{]/;
const HASH_ALGORITHM = 'sha256';

interface Positioned {
  index: number;
  line: string;
}

function attributes(source: string): Map<string, string> {
  const found = new Map<string, string>();
  for (const [, name = '', double, single] of source.matchAll(ATTRIBUTE)) {
    found.set(name.toLowerCase(), double ?? single ?? '');
  }
  return found;
}

function metaLines(html: string): Positioned[] {
  return [...html.matchAll(META_TAG)].flatMap((match) => {
    const attrs = attributes(match[1] ?? '');
    const kind = attrs.has('name') ? 'name' : 'property';
    const key = attrs.get('name') ?? attrs.get('property') ?? '';
    if (!META_KEYS.test(key)) return [];
    return [
      {
        index: match.index,
        line: ['meta', `${kind}:${key}`, attrs.get('content') ?? ''].join(FIELD_SEPARATOR),
      },
    ];
  });
}

function linkLines(html: string): Positioned[] {
  return [...html.matchAll(LINK_TAG)].flatMap((match) => {
    const attrs = attributes(match[1] ?? '');
    const rel = attrs.get('rel')?.toLowerCase() ?? '';
    if (!LINK_RELS.has(rel)) return [];
    return [
      {
        index: match.index,
        line: ['link', rel, attrs.get('hreflang') ?? '', attrs.get('href') ?? ''].join(
          FIELD_SEPARATOR,
        ),
      },
    ];
  });
}

function jsonLdLines(html: string): Positioned[] {
  return [...html.matchAll(JSON_LD)].map((match) => {
    try {
      return {
        index: match.index,
        line: ['jsonld', JSON.stringify(JSON.parse(match[1] ?? ''))].join(FIELD_SEPARATOR),
      };
    } catch {
      throw new Error('a JSON-LD block is not valid JSON');
    }
  });
}

function titleLines(html: string): Positioned[] {
  return [...html.matchAll(TITLE)].map((match) => ({
    index: match.index,
    line: ['title', match[1] ?? ''].join(FIELD_SEPARATOR),
  }));
}

export function extractHeadMetadata(html: string): string {
  const lines = [...titleLines(html), ...metaLines(html), ...linkLines(html), ...jsonLdLines(html)]
    .sort((a, b) => a.index - b.index)
    .map(({ line }) => line);
  return lines.length === 0 ? '' : `${lines.join(LINE_BREAK)}${LINE_BREAK}`;
}

export function parseJsonBody(body: string): string {
  const payload = JSON_START.test(body) ? body : (DATA_LINE.exec(body)?.[1] ?? body);
  try {
    return `${JSON.stringify(JSON.parse(payload), null, JSON_INDENT)}${LINE_BREAK}`;
  } catch {
    throw new Error('the response holds no JSON');
  }
}

export function describeBinary(content: Buffer): string {
  const digest = createHash(HASH_ALGORITHM).update(content).digest('hex');
  return `${content.length}${FIELD_SEPARATOR}${digest}${LINE_BREAK}`;
}

export function stylesheetHrefs(html: string): string[] {
  const hrefs: string[] = [];
  for (const match of html.matchAll(LINK_TAG)) {
    const attrs = attributes(match[1] ?? '');
    const href = attrs.get('href');
    if (attrs.get('rel')?.toLowerCase() === 'stylesheet' && href && !hrefs.includes(href)) {
      hrefs.push(href);
    }
  }
  return hrefs;
}
