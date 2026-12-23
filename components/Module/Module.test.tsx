import { within } from '@testing-library/react';
import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it } from 'vitest';
import { Module } from './Module';
import { moduleHeaderId } from './module.constants';

function render(ui: React.ReactElement): HTMLElement {
  const container = document.createElement('div');
  container.innerHTML = renderToStaticMarkup(ui);
  return container;
}

describe('Module', () => {
  it('renders a section, never a details or summary', () => {
    const container = render(
      <Module id="sec-x" header="HEADER">
        body
      </Module>,
    );

    const section = within(container).getByRole('region');
    expect(section.tagName).toBe('SECTION');
    expect(section.id).toBe('sec-x');
    expect(container.querySelector('details')).toBeNull();
    expect(container.querySelector('summary')).toBeNull();
  });

  it('names the section via aria-labelledby pointing at the h2', () => {
    const container = render(
      <Module id="sec-x" header="HEADER">
        body
      </Module>,
    );

    const section = within(container).getByRole('region');
    const labelledBy = section?.getAttribute('aria-labelledby');

    expect(labelledBy).toBe(moduleHeaderId('sec-x'));
    const heading = within(container).getByRole('heading', { level: 2, name: /HEADER/ });
    expect(heading.id).toBe(labelledBy);
    expect(heading.textContent).toContain('HEADER');
  });

  it('is programmatically focusable for hash navigation without adding a tab stop', () => {
    const container = render(
      <Module id="sec-x" header="HEADER">
        body
      </Module>,
    );

    expect(within(container).getByRole('region')?.getAttribute('tabindex')).toBe('-1');
  });

  it('renders body content with no interaction required', () => {
    const container = render(
      <Module id="sec-x" header="HEADER">
        <p>visible</p>
      </Module>,
    );

    expect(within(container).getByText('visible')?.textContent).toBe('visible');
  });

  it('renders unique header ids when the same component renders twice', () => {
    const container = render(
      <>
        <Module id="sec-a" header="A">
          a
        </Module>
        <Module id="sec-b" header="B">
          b
        </Module>
      </>,
    );

    expect(
      within(container).getByRole('heading', { level: 2, name: 'A A' }).getAttribute('id'),
    ).toBe(moduleHeaderId('sec-a'));
    expect(
      within(container).getByRole('heading', { level: 2, name: 'B B' }).getAttribute('id'),
    ).toBe(moduleHeaderId('sec-b'));
  });

  it('passes data-variant="green" to bodyContent when variant="green"', () => {
    const container = render(
      <Module id="sec-x" header="H" variant="green">
        body
      </Module>,
    );

    expect(container.querySelector('[data-variant="green"]')).not.toBeNull();
  });

  it('renders no data-variant attribute when variant is not set', () => {
    const container = render(
      <Module id="sec-x" header="H">
        body
      </Module>,
    );

    expect(container.querySelector('[data-variant]')).toBeNull();
  });

  it('renders the full header text with the scroll-type class hook the CSS animates', () => {
    const container = render(
      <Module id="sec-x" header="SUDO CONTACT --INIT" mobileHeader="CONTACT">
        body
      </Module>,
    );

    const typed = container.querySelectorAll('.module-scroll-type-text');
    expect(typed).toHaveLength(2);
    expect(typed[0]?.textContent).toBe('SUDO CONTACT --INIT');
    expect(typed[1]?.textContent).toBe('CONTACT');
    for (const span of typed) {
      expect(span?.getAttribute('aria-hidden')).toBeNull();
      expect(span?.getAttribute('hidden')).toBeNull();
    }
  });

  it('publishes each header length as the steps() count for the typing animation', () => {
    const container = render(
      <Module id="sec-x" header="SUDO CONTACT --INIT" mobileHeader="CONTACT">
        body
      </Module>,
    );

    const hooks = container.querySelectorAll('.module-scroll-type');
    expect(hooks[0]?.getAttribute('style')).toBe('--module-type-chars:19');
    expect(hooks[1]?.getAttribute('style')).toBe('--module-type-chars:7');
  });

  it('falls back to the desktop header for the mobile scroll-type span', () => {
    const container = render(
      <Module id="sec-x" header="HEADER">
        body
      </Module>,
    );

    const typed = container.querySelectorAll('.module-scroll-type-text');
    expect(typed[1]?.textContent).toBe('HEADER');
    expect(container.querySelectorAll('.module-scroll-type')[1]?.getAttribute('style')).toBe(
      '--module-type-chars:6',
    );
  });

  it('adds data-cv-defer attribute and module-deferred class when defer=true', () => {
    const container = render(
      <Module id="sec-x" header="H" defer>
        body
      </Module>,
    );

    const section = within(container).getByRole('region');
    expect(section?.getAttribute('data-cv-defer')).toBe('true');
    expect(section?.className).toContain('module-deferred');
  });

  it('omits data-cv-defer attribute and module-deferred class when defer is not set', () => {
    const container = render(
      <Module id="sec-x" header="H">
        body
      </Module>,
    );

    const section = within(container).getByRole('region');
    expect(section?.getAttribute('data-cv-defer')).toBeNull();
    expect(section?.className).not.toContain('module-deferred');
  });
});
