import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it } from 'vitest';
import { InlineCode } from './InlineCode';

const KEPT_WHOLE = 'ds-code-piece';

describe('inline code wrapping', () => {
  it('keeps each short piece of an identifier on one line', () => {
    expect(renderToStaticMarkup(<InlineCode>app/ds-nav.ts</InlineCode>)).toContain(KEPT_WHOLE);
  });

  it('lets an identifier with a run too long for a 320 px line wrap at its hyphens', () => {
    const markup = renderToStaticMarkup(
      <InlineCode>app/design-system-route-coverage.test.ts</InlineCode>,
    );

    expect(markup).not.toContain(KEPT_WHOLE);
    expect(markup).toContain('<wbr/>');
  });
});
