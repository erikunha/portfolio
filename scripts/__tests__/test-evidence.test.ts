import { describe, expect, it } from 'vitest';
import { isTestPath } from '@/scripts/lib/test-evidence';

describe('the files that hold assertions', () => {
  it.each([
    'features/contact/server/contact-store.contract.ts',
    'features/contact/ui/ContactForm/useContactSubmit.test.tsx',
    'features/contact/ui/ContactForm/ContactForm.setup.tsx',
    'tests/e2e/layout/section-order.spec.ts',
    'tests/support/redis-contract.ts',
    '__tests__/meta/budget.ts',
  ])('counts %s as a test file', (path) => {
    expect(isTestPath(path)).toBe(true);
  });

  it.each([
    'features/contact/server/contact-store.ts',
    'lib/contract.ts',
    'content/contact-copy.ts',
  ])('counts %s as production code', (path) => {
    expect(isTestPath(path)).toBe(false);
  });
});
