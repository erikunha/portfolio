import AxeBuilder from '@axe-core/playwright';
import type { Page } from '@playwright/test';

export const AXE_PROFILE_TAGS = ['wcag2a', 'wcag2aa', 'wcag21aa', 'wcag22aa'];

export interface AuditedScope {
  violations: Awaited<ReturnType<AxeBuilder['analyze']>>['violations'];
  applicableRules: string[];
}

export async function auditScope(page: Page, selector: string): Promise<AuditedScope> {
  const results = await new AxeBuilder({ page })
    .include(selector)
    .withTags(AXE_PROFILE_TAGS)
    .analyze();
  const applicable = [...results.passes, ...results.violations, ...results.incomplete];
  return {
    violations: results.violations,
    applicableRules: [...new Set(applicable.map((rule) => rule.id))].sort(),
  };
}
