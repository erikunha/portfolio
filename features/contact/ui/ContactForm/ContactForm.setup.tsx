import { within } from '@testing-library/react';
import { act } from 'react';
import { afterEach } from 'vitest';
import { setupUser } from '@/tests/support/user';
import { messageStore } from './messageStore';

export function setup() {
  afterEach(() => {
    act(() => messageStore.reset());
  });
}

export async function fillValidForm(container: HTMLElement) {
  const user = setupUser();
  const form = within(container);
  await user.type(form.getByRole('textbox', { name: /name:|nome:/i }), 'Ada');
  await user.type(form.getByRole('textbox', { name: /email:/i }), 'ada@example.com');
  await user.type(
    form.getByRole('textbox', { name: /message:|mensagem:/i }),
    'A platform engineering opportunity.',
  );
  return user;
}
