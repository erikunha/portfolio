import { releaseIdenticalQuestion } from '@/features/ask/server/dedup';
import { askReservationCost } from '@/features/ask/server/input-reservation';
import { ASK_BUDGET_UNITS_PER_USD, askBudgetCost } from '@/features/ask/server/usage';
import { log } from '@/lib/log/log';
import { getRedis } from '@/lib/redis/redis';
import { utcDay } from '@/lib/time/time';

export const MONTHLY_BUDGET_USD = 3;
const DAILY_BUDGET_DIVISOR = 20;
const MONTHLY_BUDGET_UNITS = MONTHLY_BUDGET_USD * ASK_BUDGET_UNITS_PER_USD;
const DAILY_BUDGET_UNITS = MONTHLY_BUDGET_UNITS / DAILY_BUDGET_DIVISOR;
const SECONDS_PER_DAY = 60 * 60 * 24;
const BUDGET_WINDOW_DAYS = 32;
const BUDGET_WINDOW_S = SECONDS_PER_DAY * BUDGET_WINDOW_DAYS;
const DAILY_BUDGET_WINDOW_S = SECONDS_PER_DAY * 2;

const BUDGET_WARN_PCT = 0.8;

export type BudgetStore = {
  capacity: number;
  dailyCapacity: number;
  reserve(budgetKey: string, tokens: number, windowSeconds?: number): Promise<number>;
  release(budgetKey: string, tokens: number): Promise<void>;
  chargeOverage(budgetKey: string, tokens: number): Promise<void>;
};

const redisBudgetStore: BudgetStore = {
  capacity: MONTHLY_BUDGET_UNITS,
  dailyCapacity: DAILY_BUDGET_UNITS,
  async reserve(budgetKey, tokens, windowSeconds = BUDGET_WINDOW_S) {
    const pipe = getRedis().pipeline();
    pipe.incrby(budgetKey, tokens);
    pipe.expire(budgetKey, windowSeconds, 'NX');
    const [used] = await pipe.exec<[number, number]>();
    return used;
  },
  async release(budgetKey, tokens) {
    await getRedis().decrby(budgetKey, tokens);
  },
  async chargeOverage(budgetKey, tokens) {
    await getRedis().incrby(budgetKey, tokens);
  },
};

let budgetStore: BudgetStore = redisBudgetStore;

export function setBudgetStore(store: BudgetStore): void {
  budgetStore = store;
}

export function getBudgetKey(): string {
  const now = new Date();
  const yyyy = now.getUTCFullYear();
  const mm = String(now.getUTCMonth() + 1).padStart(2, '0');
  return `ask:spend:${yyyy}-${mm}`;
}

export function getDailyBudgetKey(): string {
  return `ask:spend:day:${utcDay(new Date())}`;
}

export type BudgetRefusalReason = 'month' | 'day' | 'store';

type BudgetReservationKeys = {
  reserved: number;
  pct: number;
  budgetKey: string;
  dailyKey: string;
};

export type BudgetReservation =
  | ({ allowed: true } & BudgetReservationKeys)
  | ({ allowed: false; reason: BudgetRefusalReason } & BudgetReservationKeys);

async function refundReservation(keys: string[], tokens: number): Promise<void> {
  await Promise.all(
    keys.map(async (key) => {
      try {
        await budgetStore.release(key, tokens);
      } catch (refundErr) {
        log.error('budget reservation refund-on-reject failed', { key, err: refundErr });
      }
    }),
  );
}

export async function reserveBudget(maxOutputTokens: number): Promise<BudgetReservation> {
  const reserved = askReservationCost(maxOutputTokens);
  const budgetKey = getBudgetKey();
  const dailyKey = getDailyBudgetKey();
  const denied = (reason: BudgetRefusalReason, pct: number): BudgetReservation => ({
    allowed: false,
    reason,
    reserved: 0,
    pct,
    budgetKey,
    dailyKey,
  });
  try {
    const monthlyPct = (await budgetStore.reserve(budgetKey, reserved)) / budgetStore.capacity;
    if (monthlyPct > 1) {
      await refundReservation([budgetKey], reserved);
      return denied('month', monthlyPct);
    }
    let dailyPct: number;
    try {
      dailyPct =
        (await budgetStore.reserve(dailyKey, reserved, DAILY_BUDGET_WINDOW_S)) /
        budgetStore.dailyCapacity;
    } catch (dailyErr) {
      await refundReservation([budgetKey], reserved);
      throw dailyErr;
    }
    if (dailyPct > 1) {
      await refundReservation([budgetKey, dailyKey], reserved);
      log.warn('daily budget slice exhausted', { dailyPct, monthlyPct });
      return denied('day', Math.max(monthlyPct, dailyPct));
    }
    const pct = Math.max(monthlyPct, dailyPct);
    if (pct >= BUDGET_WARN_PCT) log.warn('budget approaching cap', { monthlyPct, dailyPct });
    return { allowed: true, reserved, pct, budgetKey, dailyKey };
  } catch (err) {
    log.error('budget reservation failed, rejecting request', { err });
    return denied('store', 0);
  }
}

export type CacheTokenCounts = { cacheReadTokens: number; cacheWriteTokens: number };

export type SettleParams = {
  reserved: number;
  billedInputTokens: number;
  outputTokens: number;
  budgetKey: string;
  dailyKey?: string | undefined;
} & Partial<CacheTokenCounts>;

export async function settleBudget({
  reserved,
  billedInputTokens,
  outputTokens,
  budgetKey,
  dailyKey,
  cacheReadTokens = 0,
  cacheWriteTokens = 0,
}: SettleParams): Promise<void> {
  if (reserved <= 0) {
    log.warn('budget settlement skipped: no positive reservation', { budgetKey });
    return;
  }
  const actual = askBudgetCost({
    billedInputTokens,
    outputTokens,
    cacheReadTokens,
    cacheWriteTokens,
  });
  const refund = reserved - actual;
  if (refund === 0) return;
  const keys = dailyKey === undefined ? [budgetKey] : [budgetKey, dailyKey];
  await Promise.all(
    keys.map(async (key) => {
      if (refund < 0) {
        try {
          await budgetStore.chargeOverage(key, -refund);
        } catch (err) {
          log.error('budget settlement overage charge failed', { key, err });
        }
      } else {
        try {
          await budgetStore.release(key, refund);
        } catch (err) {
          log.error('budget settlement refund failed', { key, err });
        }
      }
    }),
  );
}

export type AskReservation = {
  requestId: string;
  reserved: number;
  budgetKey: string;
  dailyKey: string;
  ipHash: string | null;
  question: string;
};

export type ReservationUsage = {
  billedInputTokens: number;
  outputTokens: number;
} & Partial<CacheTokenCounts>;

export function settleParams(
  reservation: AskReservation,
  usage: ReservationUsage | 'none',
): SettleParams {
  const { reserved, budgetKey, dailyKey } = reservation;
  if (usage === 'none') {
    return { reserved, billedInputTokens: 0, outputTokens: 0, budgetKey, dailyKey };
  }
  const { billedInputTokens, outputTokens, cacheReadTokens, cacheWriteTokens } = usage;
  const base = { reserved, billedInputTokens, outputTokens, budgetKey, dailyKey };
  if (cacheReadTokens === undefined || cacheWriteTokens === undefined) return base;
  return { ...base, cacheReadTokens, cacheWriteTokens };
}

export function abandonSettleParams(reservation: AskReservation): SettleParams | null {
  return reservation.reserved > 0 ? settleParams(reservation, 'none') : null;
}

export async function settleReservation(
  reservation: AskReservation,
  usage: ReservationUsage | 'none',
): Promise<void> {
  await settleBudget(settleParams(reservation, usage));
}

export async function abandonReservation(reservation: AskReservation): Promise<void> {
  const params = abandonSettleParams(reservation);
  if (params !== null) await settleBudget(params);
  await releaseIdenticalQuestion(reservation.ipHash, reservation.question, reservation.requestId);
}
