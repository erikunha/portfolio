import { isoWeek } from '@/lib/time/time';

const WEEK_PATTERN = /^\d{4}-W\d{2}$/;

export interface ReportArgs {
  week: string;
  release?: string;
  route?: string;
  json: boolean;
}

export type ParsedReportArgs = { ok: true; args: ReportArgs } | { ok: false; message: string };

type FlagValues = Pick<ReportArgs, 'week' | 'release' | 'route'>;

function applyFlag(
  values: FlagValues,
  flag: string | undefined,
  value: string,
): string | undefined {
  if (flag === '--week') {
    if (!WEEK_PATTERN.test(value)) return '--week looks like 2026-W48';
    values.week = value;
  } else if (flag === '--release') values.release = value;
  else if (flag === '--route') values.route = value;
  else return `unknown argument ${flag}`;
  return undefined;
}

export function parseReportArgs(argv: readonly string[], now: Date): ParsedReportArgs {
  const values: FlagValues = { week: isoWeek(now) };
  let json = false;
  for (let index = 0; index < argv.length; index += 1) {
    const flag = argv[index];
    if (flag === '--json') {
      json = true;
      continue;
    }
    const value = argv[index + 1];
    if (value === undefined || value.startsWith('--')) {
      return { ok: false, message: `${flag} needs a value` };
    }
    index += 1;
    const message = applyFlag(values, flag, value);
    if (message !== undefined) return { ok: false, message };
  }
  const { week, release, route } = values;
  return {
    ok: true,
    args: {
      week,
      json,
      ...(release === undefined ? {} : { release }),
      ...(route === undefined ? {} : { route }),
    },
  };
}
