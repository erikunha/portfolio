import { describe, expect, it } from 'vitest';
import remarkPreviewSource from './remark-preview-source.mjs';

type Position = { start: { offset: number }; end: { offset: number } };
type Node = {
  type: string;
  name?: string;
  children?: Node[];
  position?: Position;
  attributes?: { type: string; name: string; value: string }[];
};

function shownSource(document: string, elements: string[]): string | undefined {
  const children: Node[] = elements.map((element) => {
    const offset = document.indexOf(element);
    return {
      type: 'mdxJsxFlowElement',
      position: { start: { offset }, end: { offset: offset + element.length } },
    };
  });
  const preview: Node = { type: 'mdxJsxFlowElement', name: 'Preview', children, attributes: [] };
  remarkPreviewSource()({ type: 'root', children: [preview] }, { value: document });
  return preview.attributes?.find((attribute) => attribute.name === 'source')?.value;
}

const inPreview = (body: string) => `# Title\n\n<Preview id="demo">\n${body}\n</Preview>\n`;

describe('remarkPreviewSource', () => {
  it('shows sibling elements flush left, whatever indentation the page gives them', () => {
    const document = inPreview('  <Badge>ONE</Badge>\n  <Badge>TWO</Badge>');

    expect(shownSource(document, ['<Badge>ONE</Badge>', '<Badge>TWO</Badge>'])).toBe(
      '<Badge>ONE</Badge>\n<Badge>TWO</Badge>',
    );
  });

  it('keeps the nesting of an element relative to its own opening tag', () => {
    const element = '<div>\n    <span />\n  </div>';
    const document = inPreview(`  ${element}`);

    expect(shownSource(document, [element])).toBe('<div>\n  <span />\n</div>');
  });

  it('removes tab indentation the same way', () => {
    const document = inPreview('\t<KbdKey>A</KbdKey>\n\t<KbdKey>B</KbdKey>');

    expect(shownSource(document, ['<KbdKey>A</KbdKey>', '<KbdKey>B</KbdKey>'])).toBe(
      '<KbdKey>A</KbdKey>\n<KbdKey>B</KbdKey>',
    );
  });

  it('leaves a line that is indented less than the first element as written', () => {
    const element = '<pre>{`first\nsecond`}</pre>';
    const document = inPreview(`  ${element}`);

    expect(shownSource(document, [element])).toBe(element);
  });

  it('changes nothing when the first element shares its line with the opening tag', () => {
    const document = '<Preview><Badge>ONE</Badge>\n  <Badge>TWO</Badge></Preview>\n';

    expect(shownSource(document, ['<Badge>ONE</Badge>', '<Badge>TWO</Badge>'])).toBe(
      '<Badge>ONE</Badge>\n  <Badge>TWO</Badge>',
    );
  });
});
