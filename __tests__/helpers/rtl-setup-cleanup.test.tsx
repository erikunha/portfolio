import { render } from '@testing-library/react';
import { afterEach, describe, expect, it } from 'vitest';

describe('cleanup when an earlier afterEach hook throws', { shuffle: false, repeats: 2 }, () => {
  let failTeardown = false;
  let rendered = 0;

  afterEach(() => {
    if (!failTeardown) return;
    failTeardown = false;
    throw new Error('teardown failure made on purpose');
  });

  it.fails('renders, and then its teardown throws', () => {
    failTeardown = true;
    render(<button type="button">send</button>);
    rendered = document.body.childElementCount;
    expect(rendered).toBe(1);
  });

  it('still starts the next test with an empty body', () => {
    expect(rendered).toBe(1);
    expect(document.body.childElementCount).toBe(0);
  });
});
