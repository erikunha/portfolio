import { within } from '@testing-library/react';
import { afterEach, describe, expect, it } from 'vitest';
import { type MountedClient, mountClient } from '@/__tests__/helpers/render';
import { SITE_LOCALE } from '@/content/site-locale';
import { contactChrome } from '@/content/terminal-chrome';
import { ContactShell } from './ContactShell';

describe('ContactShell', () => {
  let mounted: MountedClient | undefined;

  afterEach(() => {
    mounted?.unmount();
    mounted = undefined;
  });

  it('wraps its children in the terminal chrome and body', async () => {
    mounted = await mountClient(
      <ContactShell chrome={contactChrome[SITE_LOCALE.en]}>
        <p>child</p>
      </ContactShell>,
    );
    const shell = mounted.container.querySelector('.contact-shell') as HTMLElement;
    expect(shell.querySelector('.contact-chrome')).not.toBeNull();
    const body = shell.querySelector('.contact-body') as HTMLElement;
    expect(within(body).getByText('child')).toBeVisible();
  });
});
