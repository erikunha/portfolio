import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { MOTION_BOOTSTRAP_SCRIPT } from '@/lib/motion/motion-bootstrap';
import { installMatchMedia, type MatchMediaStub } from '@/tests/support/match-media';

function runBootstrap() {
  new Function(MOTION_BOOTSTRAP_SCRIPT)();
}

describe('body motion bootstrap', () => {
  let media: MatchMediaStub;

  beforeEach(() => {
    localStorage.clear();
    delete document.body.dataset.motion;
    media = installMatchMedia(true);
  });

  afterEach(() => {
    vi.unstubAllGlobals();
    localStorage.clear();
    delete document.body.dataset.motion;
  });

  it('paints a first visit with full motion even when the system asks for reduced motion', () => {
    runBootstrap();
    expect(document.body.dataset.motion).toBe('full');
    expect(
      media.matchMedia,
      'the operating system preference must not be consulted',
    ).not.toHaveBeenCalled();
  });

  it('paints a stored OFF as reduce', () => {
    localStorage.setItem('erik.motion', 'off');
    runBootstrap();
    expect(document.body.dataset.motion).toBe('reduce');
  });

  it('paints a stored ON as full', () => {
    localStorage.setItem('erik.motion', 'on');
    runBootstrap();
    expect(document.body.dataset.motion).toBe('full');
  });

  it('paints full motion when storage throws', () => {
    const getItem = vi.spyOn(Storage.prototype, 'getItem').mockImplementation(() => {
      throw new Error('storage blocked');
    });
    try {
      runBootstrap();
      expect(document.body.dataset.motion).toBe('full');
    } finally {
      getItem.mockRestore();
    }
  });
});
