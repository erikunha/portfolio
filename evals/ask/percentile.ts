const PERCENT = 100;

export function percentile(sorted: number[], p: number): number {
  if (sorted.length === 0) return 0;
  const idx = Math.min(sorted.length - 1, Math.ceil((p / PERCENT) * sorted.length) - 1);
  return sorted[Math.max(0, idx)] ?? 0;
}
