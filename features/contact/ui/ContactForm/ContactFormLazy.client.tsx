'use client';

import { lazy, type ReactElement } from 'react';
import { OnDemandIsland } from '@/components/LazyIsland';
import type { ContactFormCopy } from '@/content/contact';
import type { TerminalChrome } from '@/content/shell-ui.schema';
import { createIslandGate } from '@/lib/dom/island-gate';

export type ContactFormProps = {
  copy: ContactFormCopy;
  chrome: TerminalChrome;
  loadingLabel: string;
  privacyNotice: ReactElement;
};

export const CONTACT_FORM_MIN_HEIGHT = 'var(--island-min-height)';

const formGate = createIslandGate();

const FormComponent = lazy(() =>
  formGate.load(() => import('./ContactForm.client').then((m) => ({ default: m.ContactForm }))),
);

export function ContactFormLazy({
  loadingLabel,
  hostId,
  ...props
}: ContactFormProps & { hostId: string }) {
  return (
    <OnDemandIsland
      gate={formGate}
      hostId={hostId}
      name="form"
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
    </OnDemandIsland>
  );
}
