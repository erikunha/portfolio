const PERCENT_SCALE = 100;
const UNITY_GAIN_RATIO = 0.75;
const HEADROOM_TRAVEL_RATIO = 0.25;
const HEADROOM_DB = 6;
const AMPLITUDE_DB_PER_DECADE = 20;

export function pctToDb(pct: number): string {
  if (pct === 0) return '-∞';
  const n = pct / PERCENT_SCALE;
  if (n <= UNITY_GAIN_RATIO) {
    const db = AMPLITUDE_DB_PER_DECADE * Math.log10(n / UNITY_GAIN_RATIO);
    return db.toFixed(1);
  }
  const db = ((n - UNITY_GAIN_RATIO) / HEADROOM_TRAVEL_RATIO) * HEADROOM_DB;
  return `+${db.toFixed(1)}`;
}
