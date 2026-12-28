'use client';
import { keepModuleSizesScript } from '@/lib/dom/module-sizes';
import { UNMARK_FAILED_ADDRESS_SCRIPT } from '@/lib/errors/failed-address';
import { motionBootstrapScript } from '@/lib/motion/motion-bootstrap';

const FIRST_SCRIPT =
  typeof window === 'undefined'
    ? `${UNMARK_FAILED_ADDRESS_SCRIPT}${keepModuleSizesScript()}${motionBootstrapScript()}`
    : '';

export function FirstScript() {
  return (
    // biome-ignore lint/security/noDangerouslySetInnerHtml: FIRST_SCRIPT is a hardcoded build-time constant, no user input
    <script suppressHydrationWarning dangerouslySetInnerHTML={{ __html: FIRST_SCRIPT }} />
  );
}
