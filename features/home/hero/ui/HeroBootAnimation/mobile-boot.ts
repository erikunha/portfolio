import { type BootTiming, typeThenLoop } from '@/features/home/hero/model/boot-timing';
import type { BootCtrl } from '@/features/home/hero/ui/HeroBootAnimation/boot-animation';
import { createPauseControl } from '@/lib/motion/pause-control';

interface MobileBootTargets {
  cmdEl: HTMLSpanElement;
  outEl: HTMLSpanElement;
}

export function runMobileBoot(
  { cmdEl, outEl }: MobileBootTargets,
  command: string,
  dialog: readonly string[],
  timing: BootTiming,
): BootCtrl {
  const dialogPause = createPauseControl((paused) => {
    if (paused) run.pause();
    else run.resume();
  });

  const run = typeThenLoop({
    command,
    dialog,
    timing,
    handoffMs: timing.interMs,
    onCommandText: (text) => {
      cmdEl.textContent = text;
    },
    onDialogText: (text) => {
      outEl.textContent = text;
    },
    startPaused: dialogPause.isPaused,
  });

  return {
    cancel: run.cancel,
    pauseDialog: dialogPause.pause,
    resumeDialog: dialogPause.resume,
  };
}
