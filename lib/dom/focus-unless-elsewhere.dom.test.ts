import { screen } from '@testing-library/dom';
import { describe, expect, it } from 'vitest';
import { focusUnlessElsewhere } from './focus-unless-elsewhere';

function markup() {
  document.body.innerHTML = `
    <form aria-label="island">
      <input aria-label="inside" />
      <input aria-label="target" />
    </form>
    <input aria-label="elsewhere" />
  `;
  return {
    scope: screen.getByRole('form', { name: 'island' }),
    inside: screen.getByLabelText<HTMLInputElement>('inside'),
    target: screen.getByLabelText<HTMLInputElement>('target'),
    elsewhere: screen.getByLabelText<HTMLInputElement>('elsewhere'),
  };
}

describe('focus that never pulls a reader away', () => {
  it('moves focus when nothing has it', () => {
    const { scope, target } = markup();

    focusUnlessElsewhere(target, scope);

    expect(document.activeElement).toBe(target);
  });

  it('moves focus within the same part of the page', () => {
    const { scope, inside, target } = markup();
    inside.focus();

    focusUnlessElsewhere(target, scope);

    expect(document.activeElement).toBe(target);
  });

  it('moves focus from a focused section that holds this part of the page', () => {
    const { scope, target } = markup();
    const section = document.createElement('section');
    section.tabIndex = -1;
    scope.before(section);
    section.append(scope);
    section.focus();

    focusUnlessElsewhere(target, scope);

    expect(document.activeElement).toBe(target);
  });

  it('leaves focus on a field in another part of the page', () => {
    const { scope, target, elsewhere } = markup();
    elsewhere.focus();

    focusUnlessElsewhere(target, scope);

    expect(document.activeElement).toBe(elsewhere);
  });
});
