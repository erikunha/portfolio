const PLACEHOLDER_PATTERN = /\{(\w+)\}/g;
const HOURS_DECIMALS = 2;
const SINGULAR_HOURS = 1;

export function fillCopy(
  template: string,
  values: Readonly<Record<string, string | number>>,
): string {
  return template.replace(PLACEHOLDER_PATTERN, (token, key: string) => {
    const value = values[key];
    return value === undefined ? token : String(value);
  });
}

export function contactHoursPhrase(
  hoursCopy: { one: string; other: string },
  hours: number,
): string {
  return fillCopy(hours === SINGULAR_HOURS ? hoursCopy.one : hoursCopy.other, {
    count: Number(hours.toFixed(HOURS_DECIMALS)),
  });
}
