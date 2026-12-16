import type { ReactNode } from 'react';
import { TerminalChromeBar } from '@/components/client/TerminalChromeBar';
import type { TerminalChrome } from '@/content/schemas';

export function ContactShell({
  chrome,
  children,
}: {
  chrome: TerminalChrome;
  children: ReactNode;
}) {
  return (
    <div className="contact-shell">
      <TerminalChromeBar
        chrome={chrome}
        className="contact-chrome"
        tagClassName="contact-channel"
      />
      <div className="contact-body">{children}</div>
    </div>
  );
}
