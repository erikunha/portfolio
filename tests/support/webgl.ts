import { vi } from 'vitest';

export function installFakeWebgl(stage: { width: number; height: number }) {
  const calls: string[] = [];
  let lost = false;
  const known: Record<string, unknown> = {
    getExtension: () => null,
    getProgramParameter: () => true,
    isContextLost: () => lost,
  };
  const context = new Proxy(
    {},
    {
      get: (_, name: string) => {
        if (name === name.toUpperCase()) return 1;
        return (...args: unknown[]) => {
          calls.push(name);
          const answer = known[name];
          return typeof answer === 'function' ? answer(...args) : {};
        };
      },
    },
  );
  vi.stubGlobal(
    'OffscreenCanvas',
    class {
      getContext = () => null;
    },
  );
  vi.spyOn(HTMLCanvasElement.prototype, 'getContext').mockImplementation(
    (type: string) => (type === 'webgl2' ? context : null) as never,
  );
  Object.defineProperty(document, 'fonts', {
    configurable: true,
    value: { load: () => Promise.resolve([]) },
  });
  vi.spyOn(Element.prototype, 'clientWidth', 'get').mockReturnValue(stage.width);
  vi.spyOn(Element.prototype, 'clientHeight', 'get').mockReturnValue(stage.height);
  return {
    calls,
    setLost: (value: boolean) => {
      lost = value;
    },
  };
}
