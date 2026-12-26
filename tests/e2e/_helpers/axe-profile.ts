import AxeBuilder from '@axe-core/playwright';
import type { Page } from '@playwright/test';

export const AXE_PROFILE_TAGS = ['wcag2a', 'wcag2aa', 'wcag21aa', 'wcag22aa'];

const LABEL_IN_NAME_RULES = ['label-content-name-mismatch'];
export const REGION_RULE = 'region';
export const LANDMARK_RULES = ['landmark-complementary-is-top-level', REGION_RULE];

export interface ScanScope {
  include?: string;
  exclude?: string;
}

export function scanAxeProfile(page: Page, { include, exclude }: ScanScope = {}) {
  const builder = new AxeBuilder({ page }).withTags(AXE_PROFILE_TAGS);
  if (include !== undefined) builder.include(include);
  if (exclude !== undefined) builder.exclude(exclude);
  return builder.analyze();
}

export function scanLabelInName(page: Page) {
  return new AxeBuilder({ page }).withRules(LABEL_IN_NAME_RULES).analyze();
}

export function scanLandmarks(page: Page) {
  return new AxeBuilder({ page }).withRules(LANDMARK_RULES).analyze();
}

export interface AuditedScope {
  violations: Awaited<ReturnType<AxeBuilder['analyze']>>['violations'];
  applicableRules: string[];
}

export async function auditScope(page: Page, selector: string): Promise<AuditedScope> {
  const results = await scanAxeProfile(page, { include: selector });
  const applicable = [...results.passes, ...results.violations, ...results.incomplete];
  return {
    violations: results.violations,
    applicableRules: [...new Set(applicable.map((rule) => rule.id))].sort(),
  };
}
