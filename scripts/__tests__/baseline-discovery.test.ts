import { describe, expect, it } from 'vitest';
import {
  describeBinary,
  extractHeadMetadata,
  parseJsonBody,
  stylesheetHrefs,
} from '../baseline/discovery';

const HTML = [
  '<html><head>',
  '<title>Erik Cunha · Senior</title>',
  '<meta name="description" content="A description"/>',
  '<meta property="og:title" content="OG title"/>',
  '<meta name="twitter:card" content="summary_large_image"/>',
  '<meta name="viewport" content="width=device-width"/>',
  '<link rel="canonical" href="https://www.erikunha.dev"/>',
  '<link rel="alternate" hrefLang="pt-BR" href="https://www.erikunha.dev/pt"/>',
  '<link rel="stylesheet" href="/a.css"/>',
  '<script type="application/ld+json">{"@type":"Person","name":"Erik"}</script>',
  '<script>self.__next_f.push([1,"x"])</script>',
  '</head><body></body></html>',
].join('');

describe('extractHeadMetadata', () => {
  const lines = extractHeadMetadata(HTML).split('\n');

  it('reads the title', () => {
    expect(lines).toContain('title\tErik Cunha · Senior');
  });

  it('reads description, Open Graph and Twitter meta tags and skips the others', () => {
    expect(lines).toContain('meta\tname:description\tA description');
    expect(lines).toContain('meta\tproperty:og:title\tOG title');
    expect(lines).toContain('meta\tname:twitter:card\tsummary_large_image');
    expect(lines.some((line) => line.includes('viewport'))).toBe(false);
  });

  it('reads the canonical and alternate links with their language', () => {
    expect(lines).toContain('link\tcanonical\t\thttps://www.erikunha.dev');
    expect(lines).toContain('link\talternate\tpt-BR\thttps://www.erikunha.dev/pt');
    expect(lines.some((line) => line.includes('/a.css'))).toBe(false);
  });

  it('reads each JSON-LD block as stable JSON and skips other scripts', () => {
    expect(lines).toContain('jsonld\t{"@type":"Person","name":"Erik"}');
    expect(lines.some((line) => line.includes('__next_f'))).toBe(false);
  });

  it('keeps the order of the document', () => {
    expect(lines.indexOf('title\tErik Cunha · Senior')).toBeLessThan(
      lines.indexOf('link\tcanonical\t\thttps://www.erikunha.dev'),
    );
  });

  it('refuses a JSON-LD block that is not valid JSON, so a broken block is never hidden', () => {
    expect(() => extractHeadMetadata('<script type="application/ld+json">{oops</script>')).toThrow(
      /JSON-LD/,
    );
  });

  it('is empty for a document with no metadata', () => {
    expect(extractHeadMetadata('<p>hi</p>')).toBe('');
  });
});

describe('parseJsonBody', () => {
  it('pretty prints a plain JSON body with a stable layout', () => {
    expect(parseJsonBody('{"b":1,"a":[1,2]}')).toBe(
      '{\n  "b": 1,\n  "a": [\n    1,\n    2\n  ]\n}\n',
    );
  });

  it('reads the data line of a server-sent event', () => {
    const body = 'event: message\ndata: {"result":{"tools":[]}}\n\n';
    expect(parseJsonBody(body)).toBe('{\n  "result": {\n    "tools": []\n  }\n}\n');
  });

  it('refuses a body that holds no JSON', () => {
    expect(() => parseJsonBody('<html>')).toThrow(/JSON/);
  });
});

describe('describeBinary', () => {
  it('gives the byte length and the sha256 of the content', () => {
    expect(describeBinary(Buffer.from('abc'))).toBe(
      '3\tba7816bf8f01cfea414140de5dae2223b00361a396177a9cb410ff61f20015ad\n',
    );
  });
});

describe('stylesheetHrefs', () => {
  it('lists the stylesheets of a document in order, once each', () => {
    const html =
      '<link rel="stylesheet" href="/_next/static/chunks/a.css" data-precedence="next"/>' +
      '<link rel="preload" as="script" href="/x.js"/>' +
      '<link rel="stylesheet" href="/_next/static/chunks/b.css"/>' +
      '<link rel="stylesheet" href="/_next/static/chunks/a.css"/>';
    expect(stylesheetHrefs(html)).toEqual([
      '/_next/static/chunks/a.css',
      '/_next/static/chunks/b.css',
    ]);
  });

  it('is empty for a document with no stylesheet', () => {
    expect(stylesheetHrefs('<p>x</p>')).toEqual([]);
  });
});
