import { render, screen } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { ErrorHeading } from './ErrorHeading.client';

const SECTION = 'sec-projects';
const TITLE = 'This page broke';

describe('leaving the error screen', () => {
  const scrolled = vi.fn();
  let section: HTMLElement;

  beforeEach(() => {
    section = document.createElement('section');
    section.id = SECTION;
    section.tabIndex = -1;
    section.scrollIntoView = scrolled;
    document.body.append(section);
  });

  afterEach(() => {
    section.remove();
    scrolled.mockReset();
    window.history.replaceState(null, '', '/');
  });

  it('shows and focuses the section the address names', () => {
    window.history.replaceState(null, '', `/#${SECTION}`);
    const { unmount } = render(<ErrorHeading>{TITLE}</ErrorHeading>);
    expect(screen.getByRole('heading', { name: TITLE })).toHaveFocus();
    expect(scrolled).not.toHaveBeenCalled();

    unmount();

    expect(scrolled).toHaveBeenCalledTimes(1);
    expect(section).toHaveFocus();
  });

  it('aligns the section again once the page rests after the scroll', () => {
    window.history.replaceState(null, '', `/#${SECTION}`);
    render(<ErrorHeading>{TITLE}</ErrorHeading>).unmount();

    window.dispatchEvent(new Event('scrollend'));

    expect(scrolled).toHaveBeenCalledTimes(2);
  });

  it('moves nothing when the address names no section', () => {
    const { unmount } = render(<ErrorHeading>{TITLE}</ErrorHeading>);

    unmount();

    expect(scrolled).not.toHaveBeenCalled();
    expect(section).not.toHaveFocus();
  });
});
