export declare const CONSTANT_ONLY_MODULES: string[];
declare const config: Record<string, unknown> & {
  mutate: string[];
  thresholds: { high: number; low: number; break: number };
};
export default config;
