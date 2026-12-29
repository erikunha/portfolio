import { act, render, screen } from '@testing-library/react';
import { renderToString } from 'react-dom/server';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { errorsClientContent } from '@/content/errors-client';
import { SITE_LOCALE } from '@/content/site-locale';
import { createIslandGate } from '@/lib/dom/island-gate';
import { IslandSlot } from './IslandSlot';
import { IslandStatus } from './IslandStatus.client';

const HOST_ID = 'host';
const COPY = errorsClientContent.en;

async function failedDownload(withSlot: boolean) {
  const gate = createIslandGate();
  const host = document.createElement('section');
  host.id = HOST_ID;
  document.body.append(host);
  render(<IslandStatus gate={gate} hostId={HOST_ID} name="terminal" locale={SITE_LOCALE.en} />);
  host.innerHTML = renderToString(
    <>
      <input aria-label="draft" />
      {withSlot ? <IslandSlot /> : null}
      <p>notes</p>
    </>,
  );
  gate.attach(host);
  await act(async () => {
    void gate.load(() => Promise.reject(new Error('Failed to load chunk')));
    gate.open();
  });
  const alert = screen.getByRole('alert');
  expect(alert).toBeVisible();
  expect(alert).toHaveTextContent(COPY.notLoaded.terminal);
  return alert;
}

describe('a failed island download', () => {
  beforeEach(() => {
    vi.stubGlobal(
      'fetch',
      vi.fn(async () => new Response(null)),
    );
  });
  afterEach(() => {
    document.body.replaceChildren();
    vi.unstubAllGlobals();
  });

  it('shows the retry button without a slot', async () => {
    await failedDownload(false);
    expect(screen.getByRole('button', { name: COPY.retryLabel })).toBeVisible();
  });

  it('places the alert between the field and notes when the slot arrives after status mounts', async () => {
    const alert = await failedDownload(true);
    const field = screen.getByRole('textbox', { name: 'draft' });
    const notes = screen.getByText('notes');
    expect(field.compareDocumentPosition(alert) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
    expect(alert.compareDocumentPosition(notes) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
  });
});
