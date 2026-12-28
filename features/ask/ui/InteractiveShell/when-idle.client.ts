export function runWhenIdle(task: () => Promise<unknown>): () => void {
  const run = () => {
    task().catch(() => undefined);
  };
  if (window.requestIdleCallback) {
    const request = window.requestIdleCallback(run);
    return () => window.cancelIdleCallback(request);
  }
  const timer = window.setTimeout(run);
  return () => window.clearTimeout(timer);
}
