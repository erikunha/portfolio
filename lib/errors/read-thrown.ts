export function attempt<T>(run: () => T): T | undefined {
  try {
    return run();
  } catch {
    return undefined;
  }
}

export function readText(thrown: unknown, key: string): string | undefined {
  const value = attempt(() => (thrown as Record<string, unknown>)[key]);
  return typeof value === 'string' ? value : undefined;
}
