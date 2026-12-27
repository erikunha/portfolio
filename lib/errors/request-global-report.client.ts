import { attempt } from '@/lib/errors/read-thrown';

export type GlobalReportHolder = typeof globalThis & {
  reportGlobalError?: (thrown: unknown) => void;
};

export function requestGlobalReport(thrown: unknown): void {
  attempt(() => (globalThis as GlobalReportHolder).reportGlobalError?.(thrown));
}
