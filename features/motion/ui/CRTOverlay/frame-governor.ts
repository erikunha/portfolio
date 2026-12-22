import {
  FRAME_GOVERNOR_RATE_DIVISORS,
  getFrameGovernorTickMultiplier,
  setFrameGovernorLevel,
} from '@/features/motion/model/frame-governor-rate';
import { createRunGates } from '@/features/motion/model/run-gates';
import {
  CRT_BASE_TICK_MS,
  createEffectStepper,
} from '@/features/motion/ui/CRTOverlay/crt-effect-stepper';
import { SYSFAIL_END, SYSFAIL_START } from '@/lib/dom/events';
import { readMotion } from '@/lib/motion/motion';
import { subscribeMotion } from '@/lib/motion/motion-change';

export { FRAME_GOVERNOR_RATE_DIVISORS, getFrameGovernorTickMultiplier };

export type FrameGovernorConfig = {
  maxLevel: number;
  windowQuantile: number;
  degradeFrameMs: number;
  recoverFrameMs: number;
  windowMs: number;
  minSamples: number;
  minWindowCoverage: number;
  evalIntervalMs: number;
  settleMs: number;
  recoverHoldMs: number;
  recoverHoldMaxMs: number;
  probationMs: number;
  stallResetMs: number;
};

export const FRAME_GOVERNOR_CONFIG: FrameGovernorConfig = {
  maxLevel: 5,
  windowQuantile: 0.75,
  degradeFrameMs: 50,
  recoverFrameMs: 25,
  windowMs: 2000,
  minSamples: 3,
  minWindowCoverage: 0.5,
  evalIntervalMs: 500,
  settleMs: 1500,
  recoverHoldMs: 10_000,
  recoverHoldMaxMs: 160_000,
  probationMs: 30_000,
  stallResetMs: 30_000,
};

type SysfailEvents = { start: string; end: string };

const DEFAULT_SYSFAIL_EVENTS: SysfailEvents = { start: SYSFAIL_START, end: SYSFAIL_END };
const NO_LEVEL = 0;
const HOLD_GROWTH = 2;
const LEVEL_DATASET_KEY = 'crtLevel';

type FrameGate = 'motion' | 'visible' | 'calm';

type Sample = { ts: number; delta: number };

function quantile(samples: Sample[], q: number): number {
  const sorted = samples.map((s) => s.delta).sort((a, b) => a - b);
  return sorted[Math.min(sorted.length - 1, Math.floor(sorted.length * q))] ?? 0;
}

function createSampleWindow(config: FrameGovernorConfig, onStall: () => void) {
  let lastTs: number | null = null;
  let settleUntil = 0;
  let samples: Sample[] = [];
  let lastEvalTs = 0;

  function settle(ts: number) {
    lastTs = ts;
    settleUntil = ts + config.settleMs;
    lastEvalTs = settleUntil;
  }

  function collect(ts: number, delta: number) {
    samples.push({ ts, delta });
    while (samples.length > config.minSamples && (samples[0]?.ts ?? ts) < ts - config.windowMs) {
      samples.shift();
    }
  }

  function isReady(ts: number): boolean {
    const spanMs = ts - (samples[0]?.ts ?? ts);
    return !(
      samples.length < config.minSamples ||
      spanMs < config.windowMs * config.minWindowCoverage ||
      ts - lastEvalTs < config.evalIntervalMs
    );
  }

  return {
    forget() {
      lastTs = null;
      samples = [];
    },
    restart(ts: number) {
      samples = [];
      lastEvalTs = ts;
    },
    add(ts: number): boolean {
      if (lastTs === null) {
        settle(ts);
        return false;
      }
      const delta = ts - lastTs;
      lastTs = ts;
      if (delta > config.stallResetMs) {
        samples = [];
        onStall();
        settle(ts);
        return false;
      }
      if (ts < settleUntil) return false;
      collect(ts, delta);
      return isReady(ts);
    },
    evaluateAt(ts: number): number {
      lastEvalTs = ts;
      return quantile(samples, config.windowQuantile);
    },
  };
}

function createLevelPolicy(
  config: FrameGovernorConfig,
  onMove: (next: number, ts: number) => void,
) {
  let level = NO_LEVEL;
  let goodSince: number | null = null;
  let recoverHold = config.recoverHoldMs;
  let probationUntil = 0;

  function moveTo(next: number, ts: number) {
    level = next;
    goodSince = null;
    onMove(level, ts);
  }

  function degrade(ts: number) {
    if (ts < probationUntil) {
      recoverHold = Math.min(recoverHold * HOLD_GROWTH, config.recoverHoldMaxMs);
    }
    probationUntil = 0;
    moveTo(level + 1, ts);
  }

  function recover(ts: number) {
    probationUntil = ts + config.probationMs;
    moveTo(level - 1, ts);
  }

  return {
    getLevel: () => level,
    forgetStreak() {
      goodSince = null;
    },
    judge(ts: number, typical: number) {
      if (typical > config.degradeFrameMs) {
        goodSince = null;
        if (level < config.maxLevel) degrade(ts);
        return;
      }
      if (probationUntil > 0 && ts >= probationUntil) {
        recoverHold = config.recoverHoldMs;
        probationUntil = 0;
      }
      if (level === NO_LEVEL || typical > config.recoverFrameMs) {
        goodSince = null;
        return;
      }
      goodSince ??= ts;
      if (ts - goodSince >= recoverHold) recover(ts);
    },
  };
}

export function createFrameGovernor(
  config: FrameGovernorConfig = FRAME_GOVERNOR_CONFIG,
  onLevelChange?: (level: number) => void,
) {
  const policy = createLevelPolicy(config, (level, ts) => {
    frames.restart(ts);
    onLevelChange?.(level);
  });
  const frames = createSampleWindow(config, policy.forgetStreak);

  return {
    sample(ts: number) {
      if (frames.add(ts)) policy.judge(ts, frames.evaluateAt(ts));
    },
    pause() {
      frames.forget();
      policy.forgetStreak();
    },
    getLevel: policy.getLevel,
  };
}

let holders = 0;
let currentLevel = NO_LEVEL;
let raf = 0;
let sampling = false;
let detach: (() => void) | undefined;

function publish(level: number) {
  currentLevel = level;
  setFrameGovernorLevel(level);
  document.documentElement.dataset[LEVEL_DATASET_KEY] = String(level);
}

function start(sysfail: SysfailEvents) {
  const stepper = createEffectStepper();
  let lastStepTs = Number.NEGATIVE_INFINITY;
  const machine = createFrameGovernor(FRAME_GOVERNOR_CONFIG, (level) => {
    stepper.hold();
    lastStepTs = Number.NEGATIVE_INFINITY;
    publish(level);
  });
  document.documentElement.dataset[LEVEL_DATASET_KEY] = String(NO_LEVEL);

  function tick(ts: number) {
    if (!sampling) return;
    machine.sample(ts);
    if (
      currentLevel > NO_LEVEL &&
      ts - lastStepTs >= CRT_BASE_TICK_MS * getFrameGovernorTickMultiplier()
    ) {
      lastStepTs = ts;
      stepper.step(ts);
    }
    raf = requestAnimationFrame(tick);
  }
  const gates = createRunGates<FrameGate>(
    { motion: readMotion(), visible: !document.hidden, calm: true },
    (open) => {
      sampling = open;
      machine.pause();
      stepper.hold();
      if (open) raf = requestAnimationFrame(tick);
      else cancelAnimationFrame(raf);
    },
  );

  const unsubscribeMotion = subscribeMotion((on) => gates.set('motion', on));
  const onVisibility = () => gates.set('visible', !document.hidden);
  const onSysfailStart = () => gates.set('calm', false);
  const onSysfailEnd = () => gates.set('calm', true);
  document.addEventListener('visibilitychange', onVisibility);
  window.addEventListener(sysfail.start, onSysfailStart);
  window.addEventListener(sysfail.end, onSysfailEnd);
  gates.sync();

  detach = () => {
    sampling = false;
    cancelAnimationFrame(raf);
    unsubscribeMotion();
    document.removeEventListener('visibilitychange', onVisibility);
    window.removeEventListener(sysfail.start, onSysfailStart);
    window.removeEventListener(sysfail.end, onSysfailEnd);
  };
}

function stop() {
  detach?.();
  detach = undefined;
  currentLevel = NO_LEVEL;
  setFrameGovernorLevel(NO_LEVEL);
  delete document.documentElement.dataset[LEVEL_DATASET_KEY];
}

export function acquireFrameGovernor(sysfail: SysfailEvents = DEFAULT_SYSFAIL_EVENTS): () => void {
  if (typeof window === 'undefined') return () => undefined;
  holders++;
  if (holders === 1) start(sysfail);
  let released = false;
  return () => {
    if (released) return;
    released = true;
    holders--;
    if (holders === 0) stop();
  };
}
