'use client';

import { lazy, type ReactElement } from 'react';
import { LazyIsland } from '@/components/LazyIsland';
import type { ContactFormCopy } from '@/content/contact';
import type { TerminalChrome } from '@/content/shell-ui.schema';

export type ContactFormProps = {
  copy: ContactFormCopy;
  chrome: TerminalChrome;
  loadingLabel: string;
  privacyNotice: ReactElement;
};

export const CONTACT_FORM_MIN_HEIGHT = 'var(--island-min-height)';

const FormComponent = lazy(() =>
  import('./ContactForm.client').then((m) => ({ default: m.ContactForm })),
);

export function ContactFormLazy({ loadingLabel, ...props }: ContactFormProps) {
  return (
    <LazyIsland
      minHeight={CONTACT_FORM_MIN_HEIGHT}
      loading={
        <div
          className="contact-shell contact-loading"
          role="status"
          aria-busy="true"
          aria-label={loadingLabel}
        />
      }
    >
      <FormComponent {...props} />
    </LazyIsland>
  );
}
