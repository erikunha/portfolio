import { HOURS_PER_DAY, SECONDS_PER_HOUR } from '@/lib/time/time';

const ERR_KV_TTL_DAYS = 7;

export const ERR_KV_TTL_S = ERR_KV_TTL_DAYS * HOURS_PER_DAY * SECONDS_PER_HOUR;
