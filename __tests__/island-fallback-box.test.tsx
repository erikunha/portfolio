import { render, screen } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { contactFormProps } from '@/__tests__/helpers/contact-form';
import { SECTION_ID } from '@/content/section-registry';
import { shellUi } from '@/content/shell-ui';
import { SITE_LOCALE } from '@/content/site-locale';
import { shellChrome } from '@/content/terminal-chrome';
import {
  InteractiveShellLazy,
  SHELL_MIN_HEIGHT,
} from '@/features/ask/ui/InteractiveShell/InteractiveShellLazy.client';
import {
  CONTACT_FORM_MIN_HEIGHT,
  ContactFormLazy,
} from '@/features/contact/ui/ContactForm/ContactFormLazy.client';

vi.mock('next/navigation', () => ({ usePathname: () => '/' }));
vi.mock('@/features/contact/ui/ContactForm/ContactForm.client', () => {
  throw new Error('chunk failed to load');
});
vi.mock('@/features/ask/ui/InteractiveShell/InteractiveShell.client', () => {
  throw new Error('chunk failed to load');
});

const MIN_HEIGHT_VAR = '--eb-min-height';

beforeEach(() => {
  vi.stubGlobal(
    'fetch',
    vi.fn(async () => new Response(null, { status: 204 })),
  );
  vi.spyOn(console, 'error').mockImplementation(() => undefined);
});

afterEach(() => {
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

describe('a crashed island keeps the box its loading state reserved', () => {
  it('keeps the contact form height', async () => {
    render(
      <ContactFormLazy
        hostId={SECTION_ID.contact}
        {...contactFormProps(SITE_LOCALE.en)}
        loadingLabel="loading"
      />,
    );
    const alert = await screen.findByRole('alert');
    expect(alert.style.getPropertyValue(MIN_HEIGHT_VAR)).toBe(CONTACT_FORM_MIN_HEIGHT);
  });

  it('keeps the interactive shell height', async () => {
    render(
      <InteractiveShellLazy
        hostId={SECTION_ID.shell}
        locale={SITE_LOCALE.en}
        ui={shellUi[SITE_LOCALE.en]}
        chrome={shellChrome[SITE_LOCALE.en]}
        loadingLabel="loading"
      />,
    );
    const alert = await screen.findByRole('alert');
    expect(alert.style.getPropertyValue(MIN_HEIGHT_VAR)).toBe(SHELL_MIN_HEIGHT);
  });
});
