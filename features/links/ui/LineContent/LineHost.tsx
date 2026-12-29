import { BREAK_AFTER, BreakAfter } from '@/components/BreakAfter';

export function LineHost({ children }: { children: string }) {
  return <BreakAfter chars={BREAK_AFTER.host}>{children}</BreakAfter>;
}
