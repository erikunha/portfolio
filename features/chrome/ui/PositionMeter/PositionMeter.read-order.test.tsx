import { render } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { PositionMeter } from './PositionMeter.client';

const PAGE_HEIGHT = 5000;
const VIEWPORT_HEIGHT = 1000;

describe('PositionMeter read order', () => {
  let callbacks: FrameRequestCallback[] = [];
  let heightReads = 0;

  const scrollTo = (y: number) => {
    vi.stubGlobal('scrollY', y);
    window.dispatchEvent(new Event('scroll'));
  };

  const runFrames = () => {
    for (const callback of callbacks.splice(0)) callback(0);
  };

  beforeEach(() => {
    callbacks = [];
    vi.stubGlobal('requestAnimationFrame', (callback: FrameRequestCallback) =>
      callbacks.push(callback),
    );
    vi.stubGlobal('cancelAnimationFrame', () => undefined);
    vi.stubGlobal('innerHeight', VIEWPORT_HEIGHT);
    vi.stubGlobal('scrollY', 0);
    Object.defineProperty(document.documentElement, 'scrollHeight', {
      get: () => {
        heightReads += 1;
        return PAGE_HEIGHT;
      },
      configurable: true,
    });
  });

  afterEach(() => {
    vi.unstubAllGlobals();
    document.body.replaceChildren();
    Reflect.deleteProperty(document.documentElement, 'scrollHeight');
  });

  it('measures during the scroll event and leaves only the write for the frame', () => {
    const line = document.createElement('div');
    line.dataset.positionTarget = '';
    document.body.append(line);
    render(<PositionMeter />);
    heightReads = 0;
    scrollTo(2000);
    expect(heightReads).toBe(1);
    expect(line.style.getPropertyValue('--posf')).toBe('0');
    runFrames();
    expect(heightReads, 'a read inside the frame comes after other writers').toBe(1);
    expect(line.style.getPropertyValue('--posf')).toBe('0.5');
  });

  it('asks for no frame while the whole percent stays the same', () => {
    render(<PositionMeter />);
    scrollTo(2000);
    runFrames();
    scrollTo(2001);
    expect(callbacks).toHaveLength(0);
  });
});
