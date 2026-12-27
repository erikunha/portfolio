export type Glyph = readonly [wide: string, narrow: string];

const BASE = 36;
const WIDE_COLUMNS = 15;
const NARROW_COLUMNS = 11;
const COLUMNS = [WIDE_COLUMNS, NARROW_COLUMNS] as const;
const BETWEEN = '  ';
const COLUMN_STRIDE = 7;
const ROW_STRIDE = 3;
const DIGITS = 10;

export const ZERO: Glyph = [
  '35k 6bg cn2 oin npr npr npr npr npr npr npr npr npr npr npr oin cn2 6bg 35k',
  'e4 se 1hr 1dz 1dz 1dz 1dz 1dz 1dz 1dz 1dz 1dz 1hr se e4',
];

export function numberRows(glyphs: readonly Glyph[], narrow: boolean): string {
  const size = narrow ? 1 : 0;
  const digits = glyphs.map((glyph) => glyph[size].split(' '));
  return (digits[0] ?? [])
    .map((_, row) =>
      digits
        .map((digit, place) =>
          Number.parseInt(digit[row] ?? '', BASE)
            .toString(2)
            .padStart(COLUMNS[size], '0')
            .replace(/./g, (bit, column: number) =>
              bit === '1'
                ? String((column * COLUMN_STRIDE + row * ROW_STRIDE + place) % DIGITS)
                : ' ',
            ),
        )
        .join(BETWEEN),
    )
    .join('\n');
}
