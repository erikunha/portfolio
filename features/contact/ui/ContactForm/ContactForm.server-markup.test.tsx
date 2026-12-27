import { createElement } from 'react';
import { renderToString } from 'react-dom/server';
import { describe, expect, it, vi } from 'vitest';
import { contactFormProps } from '@/__tests__/helpers/contact-form';
import { SITE_LOCALE } from '@/content/site-locale';
import { isHoneypotTripped } from '@/features/contact/model/validation';
import { ContactForm } from './ContactForm.client';

vi.mock('next/navigation', () => ({ usePathname: () => '/' }));

function serverForm() {
  const html = renderToString(createElement(ContactForm, contactFormProps(SITE_LOCALE.en)));
  const host = document.createElement('div');
  host.innerHTML = html;
  return host.querySelector('form') as HTMLFormElement;
}

describe('ContactForm server markup before hydration', () => {
  it('posts to a javascript: action so a native submit never puts the fields in the URL', () => {
    const form = serverForm();

    expect(form.getAttribute('action') ?? '').toMatch(/^javascript:/);
  });

  it('sets no method that would send the fields natively', () => {
    const form = serverForm();

    expect(form.hasAttribute('method')).toBe(false);
    expect(form.getAttribute('formmethod')).toBeNull();
  });

  it('submits a filled trap field under the name the server rejects', () => {
    const form = serverForm();
    const trap = [...form.elements].find((field) => field.getAttribute('tabindex') === '-1');
    (trap as HTMLInputElement).value = 'Acme';

    expect(isHoneypotTripped(Object.fromEntries(new FormData(form)))).toBe(true);
  });
});
