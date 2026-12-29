import { expect, it, vi } from 'vitest';
import { pulls } from '@/tests/support/city-pulls';
import { camera, lens } from './camera';
import { engine } from './gl';
import { layout } from './layout';

it('uploads the exact scenery allocation and draws each group from its first record', async () => {
  const city = layout(pulls(2, 1), false);
  const [short, tall] = city.done;
  const [open] = city.wip;
  if (!short || !tall || !open) throw new Error('missing buildings');
  short.floors = 39;
  tall.floors = 40;
  city.roads = [
    [0, 0, 0, 0],
    [0, 0, 120, 0],
    [0, 0, 0, 121],
  ];
  city.cars = [[1, 2, 3, 4, 5, 6]];

  const uploads: Float32Array[] = [];
  const offsets: number[] = [];
  const draws: number[][] = [];
  const calls: Record<string, unknown> = {
    createProgram: () => ({}),
    createShader: () => ({}),
    getExtension: () => null,
    getProgramParameter: () => true,
    isContextLost: () => false,
    bufferData: (_target: number, data: Float32Array) => uploads.push(data),
    vertexAttribPointer: (index: number, ...args: number[]) => {
      if (index === 0) offsets.push(args[4] ?? -1);
    },
    drawArraysInstanced: (...args: number[]) => draws.push(args),
  };
  const gl = new Proxy(calls, { get: (target, name: string) => target[name] ?? (() => ({})) });
  const canvas = Object.assign(new EventTarget(), { getContext: () => gl });
  const allocations: Float32Array[] = [];
  const allocate = new Proxy(Float32Array, {
    construct: (target, args) => {
      const data = Reflect.construct(target, args);
      if (typeof args[0] === 'number') allocations.push(data);
      return data;
    },
  });
  vi.stubGlobal('Float32Array', allocate);
  try {
    const gpu = engine({
      canvas: canvas as unknown as HTMLCanvasElement,
      city,
      view: {
        width: 800,
        height: 350,
        ratio: 1,
        narrow: false,
        lens: lens(800, 350, false),
        shade: [],
      },
      pause: async () => undefined,
      redraw: () => undefined,
      away: () => undefined,
      fail: () => undefined,
    });
    if (!gpu) throw new Error('missing engine');
    await gpu.build();
    gpu.draw({
      seconds: 0,
      cam: camera(),
      hot: null,
      lead: null,
      lit: [0, 0],
      dimmed: 0,
      unshaded: 0,
    });
  } finally {
    vi.unstubAllGlobals();
  }

  const [data] = uploads;
  if (!data) throw new Error('missing scenery upload');
  const kinds = Array.from(data).filter((_, index) => index % 12 === 11);
  expect(kinds).toEqual([...Array(16).fill(0), 2, 2, 2, 2, 3, 4, 5, 6, 1, 1]);
  const ground = [
    [0, 0, 0, 0, 0, 0, 0, 0, 0.3, 0, 0, 2],
    [0, 0, 0, 0, 120, 0, 0, 0, 0.3, 0, 0, 2],
    [0, 0, 0, 0, 0, 0, 60.5, 0, 0.3, 0, 0, 2],
    [0, 0, 60.5, 0, 0, 0, 121, 0, 0.3, 0, 0, 2],
    [1, 2, 3, 4, 5, 6, 0, 0, 0, 0, 0, 3],
  ];
  expect(data.slice(16 * 12, 21 * 12)).toEqual(new Float32Array(ground.flat()));
  expect(offsets).toEqual([0, 0, 768, 1008, 1056, 1104, 1152, 1200]);
  expect(draws.map((draw) => draw[3])).toEqual([2, 2, 5, 1, 1, 1, 1, 1]);
  expect(uploads).toHaveLength(1);
  expect(allocations.includes(data)).toBe(true);
});
