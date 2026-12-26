import type { BrowserContext, Page } from '@playwright/test';
import { MOTION_CHOICE, MOTION_STORAGE_KEY } from '@/lib/motion/motion-change';

export { MOTION_CHOICE, MOTION_STORAGE_KEY };

const GOVERNED_CRT_ANIMATION = /^crt-/;
const FULL_RATE_LEVEL = '0';

export interface RunningAnimation {
  name: string;
  endless: boolean;
}

type MotionChoice = (typeof MOTION_CHOICE)[keyof typeof MOTION_CHOICE];

async function seedMotionChoice(
  target: Page | BrowserContext,
  choice: MotionChoice,
): Promise<void> {
  await target.addInitScript(
    ([key, value]) => {
      try {
        if (localStorage.getItem(key) === null) localStorage.setItem(key, value);
        // biome-ignore lint/suspicious/noEmptyBlockStatements: storage can be blocked on about:blank
      } catch {}
    },
    [MOTION_STORAGE_KEY, choice] as const,
  );
}

export async function freezeMotion(target: Page | BrowserContext): Promise<void> {
  await seedMotionChoice(target, MOTION_CHOICE.off);
}

export function runningAnimations(page: Page): Promise<RunningAnimation[]> {
  return page.evaluate(
    ([pattern, fullRate]) => {
      const level = document.documentElement.dataset.crtLevel;
      const governed = level !== undefined && level !== fullRate;
      return document
        .getAnimations()
        .filter((animation) => {
          const name = (animation as CSSAnimation).animationName;
          const steppedByGovernor = governed && new RegExp(pattern).test(name);
          return animation.playState === 'running' || steppedByGovernor;
        })
        .map((animation) => ({
          name: (animation as CSSAnimation).animationName,
          endless: animation.effect?.getTiming().iterations === Number.POSITIVE_INFINITY,
        }))
        .filter((animation) => Boolean(animation.name));
    },
    [GOVERNED_CRT_ANIMATION.source, FULL_RATE_LEVEL] as const,
  );
}
