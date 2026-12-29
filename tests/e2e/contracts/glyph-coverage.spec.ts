import { DS_ROUTES } from '@/app/(en)/design-system/_components/ds-nav';
import { freezeMotion } from '@/tests/e2e/_helpers/motion';
import { gotoSettled } from '@/tests/e2e/_helpers/streamed';
import { mountDeferredIslands } from '@/tests/e2e/_helpers/surfaces';
import { type CDPSession, expect, type Page, test } from '@/tests/e2e/_helpers/test';
import { renderEverything } from '@/tests/e2e/_helpers/words';

const PAGE_ROUTES = ['/', '/pt', '/links', '/links/en', '/cv', '/pt/cv', '/summary', '/pt/summary'];
const ROUTES = [...PAGE_ROUTES, ...DS_ROUTES];
const CDP_ENGINE = 'chromium';
const ELEMENT_NODE = 1;
const TEXT_NODE = 3;
const WHOLE_TREE = -1;
const DETACHED_NODE =
  'Protocol error (CSS.getPlatformFontsForNode): Could not find node with given id';
const CLASS_ATTRIBUTE = 'class';
const ATTRIBUTE_PAIR = 2;
const TEXT_SAMPLE_LENGTH = 40;
const GENERATED_CONTENT = 'generated content';
const CONTROL_ROUTE = '/links/en';
const FOREIGN_GLYPH = '漢';
const DEFERRED_ISLAND_HOST = '.ctz-host';
const UNMOUNTED_ISLAND = `[aria-busy="true"], ${DEFERRED_ISLAND_HOST}:not(:has([data-testid="contact-timezone"]))`;
const ISLAND_MOUNT_TIMEOUT_MS = 20_000;

interface DomNode {
  nodeId: number;
  nodeType: number;
  localName: string;
  nodeValue: string;
  attributes?: string[];
  children?: DomNode[];
  pseudoElements?: DomNode[];
}

interface Scan {
  selfHostedGlyphs: number;
  machineFonts: string[];
}

const ownText = (node: DomNode): string =>
  (node.children ?? [])
    .filter((child) => child.nodeType === TEXT_NODE)
    .map((child) => child.nodeValue.trim())
    .join(' ')
    .trim();

function textBearers(node: DomNode): DomNode[] {
  const below = (node.children ?? []).flatMap(textBearers);
  const draws =
    node.nodeType === ELEMENT_NODE &&
    (ownText(node) !== '' || (node.pseudoElements ?? []).length > 0);
  return draws ? [node, ...below] : below;
}

function classOf(node: DomNode): string | undefined {
  const attributes = node.attributes ?? [];
  for (let index = 0; index < attributes.length; index += ATTRIBUTE_PAIR) {
    if (attributes[index] === CLASS_ATTRIBUTE) return attributes[index + 1];
  }
  return undefined;
}

function describeNode(node: DomNode): string {
  const className = classOf(node);
  const tag =
    className === undefined ? `<${node.localName}>` : `<${node.localName} class="${className}">`;
  return `${tag} ${ownText(node).slice(0, TEXT_SAMPLE_LENGTH) || GENERATED_CONTENT}`;
}

async function inspectFonts(client: CDPSession, root: DomNode, scan: Scan) {
  for (const node of textBearers(root)) {
    const { fonts } = await client.send('CSS.getPlatformFontsForNode', { nodeId: node.nodeId });
    for (const font of fonts) {
      if (font.isCustomFont) scan.selfHostedGlyphs += font.glyphCount;
      else scan.machineFonts.push(`${describeNode(node)} -> ${font.familyName}`);
    }
  }
}

async function scanFonts(page: Page, afterSnapshot?: () => Promise<void>): Promise<Scan> {
  const client = await page.context().newCDPSession(page);
  const scan: Scan = { selfHostedGlyphs: 0, machineFonts: [] };
  try {
    await client.send('DOM.enable');
    await client.send('CSS.enable');
    const { root } = await client.send('DOM.getDocument', { depth: WHOLE_TREE });
    await afterSnapshot?.();
    try {
      await inspectFonts(client, root, scan);
    } catch (error) {
      if (!(error instanceof Error && error.message.includes(DETACHED_NODE))) throw error;
      const fresh = await client.send('DOM.getDocument', { depth: WHOLE_TREE });
      scan.selfHostedGlyphs = 0;
      await inspectFonts(client, fresh.root, scan);
    }
  } finally {
    await client.detach();
  }
  return { ...scan, machineFonts: [...new Set(scan.machineFonts)].sort() };
}

test.describe('every glyph is drawn by a self-hosted face', { tag: '@cross-browser' }, () => {
  test.skip(
    ({ browserName }) => browserName !== CDP_ENGINE,
    'CSS.getPlatformFontsForNode is a Chromium DevTools call; __tests__/meta/glyph-coverage.test.ts holds the same property for every engine from the font files',
  );

  async function settledScan(page: Page): Promise<Scan> {
    await expect(
      page.locator(UNMOUNTED_ISLAND),
      'every lazy island replaced its placeholder, so no node leaves the document mid-scan',
    ).toHaveCount(0, { timeout: ISLAND_MOUNT_TIMEOUT_MS });
    return scanFonts(page);
  }

  test('the scan reports a glyph no self-hosted face holds', async ({ page }) => {
    await freezeMotion(page);
    await gotoSettled(page, CONTROL_ROUTE);
    await page.evaluate((glyph) => {
      const probe = document.createElement('p');
      probe.textContent = glyph;
      document.body.append(probe);
    }, FOREIGN_GLYPH);
    const scan = await settledScan(page);
    expect(
      scan.machineFonts.filter((entry) => entry.startsWith(`<p> ${FOREIGN_GLYPH} -> `)),
      'a CJK ideograph is in neither face, so a scan that does not report it reports nothing',
    ).toHaveLength(1);
  });

  test('checks the replacement when a text node leaves during the scan', async ({ page }) => {
    await freezeMotion(page);
    await gotoSettled(page, CONTROL_ROUTE);
    const original = await page.evaluateHandle(() => {
      const probe = document.createElement('p');
      probe.textContent = 'Pending';
      return document.body.appendChild(probe);
    });
    const scan = await scanFonts(page, async () => {
      await original.evaluate((probe, glyph) => {
        const replacement = document.createElement('p');
        replacement.textContent = glyph;
        probe.replaceWith(replacement);
      }, FOREIGN_GLYPH);
    });
    expect(scan.machineFonts.some((entry) => entry.startsWith(`<p> ${FOREIGN_GLYPH} -> `))).toBe(
      true,
    );
  });

  for (const route of ROUTES) {
    test(`${route} falls back to no font of the machine`, async ({ page }) => {
      await freezeMotion(page);
      await gotoSettled(page, route);
      await renderEverything(page);
      if ((await page.locator(DEFERRED_ISLAND_HOST).count()) > 0) await mountDeferredIslands(page);
      const scan = await settledScan(page);
      expect(scan.selfHostedGlyphs, 'the scan must reach rendered text').toBeGreaterThan(0);
      expect(
        scan.machineFonts,
        'a glyph the self-hosted face lacks is drawn by a font of the machine, so its width and shape differ per visitor and the layout moves: add the glyph to the face or use one it holds',
      ).toEqual([]);
    });
  }
});
