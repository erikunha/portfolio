import { render, screen } from '@testing-library/react';
import { describe, expect, it } from 'vitest';
import { Preview } from './Preview';
import { PREVIEW_SOURCE_ARIA_LABEL_FALLBACK, PREVIEW_SOURCE_LABEL } from './preview.constants';

const SOURCE = '<Button>Save</Button>';
const PREVIEW_ID = 'button-primary';

describe('Preview', () => {
  it('renders its children inside the preview container', () => {
    render(
      <Preview>
        <button type="button">Live demo</button>
      </Preview>,
    );
    const container = screen.getByTestId('ds-preview');
    expect(container).toContainElement(screen.getByRole('button', { name: 'Live demo' }));
  });

  it('puts the id on the container so the page can link to it', () => {
    render(
      <Preview id={PREVIEW_ID}>
        <span>demo</span>
      </Preview>,
    );
    expect(screen.getByTestId('ds-preview')).toHaveAttribute('id', PREVIEW_ID);
  });

  it('shows no source block without a source', () => {
    render(
      <Preview>
        <span>demo</span>
      </Preview>,
    );
    expect(screen.queryByText(PREVIEW_SOURCE_LABEL)).toBeNull();
    expect(screen.queryByRole('group')).toBeNull();
  });

  it('shows the source label and the source text in a focusable code region named after the id', () => {
    render(
      <Preview id={PREVIEW_ID} source={SOURCE}>
        <span>demo</span>
      </Preview>,
    );
    expect(screen.getByText(PREVIEW_SOURCE_LABEL)).toBeVisible();
    const region = screen.getByRole('group', { name: `${PREVIEW_ID} source code` });
    expect(region).toHaveAttribute('tabindex', '0');
    expect(region.textContent).toBe(SOURCE);
  });

  it('names the source region with the fallback when there is no id', () => {
    render(
      <Preview source={SOURCE}>
        <span>demo</span>
      </Preview>,
    );
    expect(screen.getByRole('group', { name: PREVIEW_SOURCE_ARIA_LABEL_FALLBACK })).toBeVisible();
  });
});
