const PERCENT_SCALE = 100;
const UNITY_GAIN_RATIO = 0.75;
const HEADROOM_TRAVEL_RATIO = 0.25;
const HEADROOM_DB = 6;
const AMPLITUDE_DB_PER_DECADE = 20;

const DB_DECIMALS = 1;
const DEFAULT_NUMBER_LANG = 'en-US';

const formatDb = (db: number, numberLang: string): string =>
  db.toLocaleString(numberLang, {
    minimumFractionDigits: DB_DECIMALS,
    maximumFractionDigits: DB_DECIMALS,
  });

export function pctToDb(pct: number, numberLang: string = DEFAULT_NUMBER_LANG): string {
  if (pct === 0) return '-∞';
  const n = pct / PERCENT_SCALE;
  if (n <= UNITY_GAIN_RATIO) {
    const db = AMPLITUDE_DB_PER_DECADE * Math.log10(n / UNITY_GAIN_RATIO);
    return formatDb(db, numberLang);
  }
  const db = ((n - UNITY_GAIN_RATIO) / HEADROOM_TRAVEL_RATIO) * HEADROOM_DB;
  return `+${formatDb(db, numberLang)}`;
}
