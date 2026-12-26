import type { ReactNode } from 'react';
import { TerminalChromeBar } from '@/components/TerminalChromeBar';
import type { TerminalChrome } from '@/content/shell-ui.schema';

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
