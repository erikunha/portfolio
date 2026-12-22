import { beforeEach, describe, expect, it } from 'vitest';
import references from './qr.reference.json';

type QrModule = typeof import('@/features/links/model/qr');

let qrMatrix: QrModule['qrMatrix'];
let qrSvgPath: QrModule['qrSvgPath'];

beforeEach(async () => {
  ({ qrMatrix, qrSvgPath } = await import('@/features/links/model/qr'));
});

const MASK_FORMULAS: ReadonlyArray<(i: number, j: number) => boolean> = [
  (i, j) => (i + j) % 2 === 0,
  (i) => i % 2 === 0,
  (_i, j) => j % 3 === 0,
  (i, j) => (i + j) % 3 === 0,
  (i, j) => (Math.floor(i / 2) + Math.floor(j / 3)) % 2 === 0,
  (i, j) => ((i * j) % 2) + ((i * j) % 3) === 0,
  (i, j) => (((i * j) % 2) + ((i * j) % 3)) % 2 === 0,
  (i, j) => (((i * j) % 3) + ((i + j) % 2)) % 2 === 0,
];

const ALIGNMENT_CENTRES: Record<number, readonly number[]> = {
  1: [],
  2: [6, 18],
  3: [6, 22],
  4: [6, 26],
  5: [6, 30],
  6: [6, 34],
  7: [6, 22, 38],
  8: [6, 24, 42],
  9: [6, 26, 46],
  10: [6, 28, 50],
};

function levelMFormatBits(mask: number): number {
  let remainder = mask << 10;
  for (let bit = 14; bit >= 10; bit--) {
    if (remainder & (1 << bit)) remainder ^= 0x537 << (bit - 10);
  }
  return ((mask << 10) | remainder) ^ 0x5412;
}

function formatCopies(modules: readonly (readonly boolean[])[]): [number, number] {
  const size = modules.length;
  let first = 0;
  let second = 0;
  for (let i = 0; i < 15; i++) {
    const firstRow = i < 6 ? i : i < 8 ? i + 1 : size - 15 + i;
    const secondColumn = i < 8 ? size - 1 - i : i === 8 ? 7 : 14 - i;
    if (modules[firstRow]?.[8]) first |= 1 << i;
    if (modules[8]?.[secondColumn]) second |= 1 << i;
  }
  return [first, second];
}

function maskOf(modules: readonly (readonly boolean[])[]): number {
  const [first, second] = formatCopies(modules);
  expect(second, 'both format copies must agree').toBe(first);
  const mask = MASK_FORMULAS.findIndex((_, id) => levelMFormatBits(id) === first);
  expect(mask, 'format bits must be a level M codeword').toBeGreaterThanOrEqual(0);
  return mask;
}

function isDataModule(version: number, size: number, row: number, col: number): boolean {
  const inFinder =
    (row < 9 && col < 9) || (row < 9 && col >= size - 8) || (row >= size - 8 && col < 9);
  const onTiming = row === 6 || col === 6;
  const inVersionInfo =
    version >= 7 && ((row < 6 && col >= size - 11) || (col < 6 && row >= size - 11));
  const centres = ALIGNMENT_CENTRES[version] ?? [];
  const inAlignment = centres.some((r) =>
    centres.some(
      (c) =>
        Math.abs(row - r) <= 2 &&
        Math.abs(col - c) <= 2 &&
        !(r === 6 && c === 6) &&
        !(r === 6 && c === size - 7) &&
        !(r === size - 7 && c === 6),
    ),
  );
  return !(inFinder || onTiming || inVersionInfo || inAlignment);
}

function isFormatModule(size: number, row: number, col: number): boolean {
  const besideTopLeft = (row === 8 && col < 9 && col !== 6) || (col === 8 && row < 9 && row !== 6);
  return besideTopLeft || (row === 8 && col >= size - 8) || (col === 8 && row >= size - 7);
}

function unmasked(modules: readonly (readonly boolean[])[], version: number): string[] {
  const formula = MASK_FORMULAS[maskOf(modules)];
  const size = modules.length;
  return modules.map((cells, row) =>
    cells
      .map((dark, col) => {
        if (isFormatModule(size, row, col)) return 'f';
        const flip = isDataModule(version, size, row, col) && formula?.(row, col);
        return dark !== Boolean(flip) ? '1' : '0';
      })
      .join(''),
  );
}

function fromHexRows(rows: readonly string[]): boolean[][] {
  return rows.map((hex) =>
    Array.from(BigInt(`0x${hex}`).toString(2).padStart(rows.length, '0'), (bit) => bit === '1'),
  );
}

describe('qrMatrix against libqrencode 4.1.1 (qrencode -8 -l M -m 0 -t ASCII, ISO/IEC 18004)', () => {
  it('draws every reference symbol, whatever mask each encoder picks', () => {
    for (const { text, version, rows } of references) {
      const matrix = qrMatrix(text);
      expect(matrix.version, text).toBe(version);
      expect(unmasked(matrix.modules, version), text).toEqual(unmasked(fromHexRows(rows), version));
    }
  });
});

const URL_UNDER_TEST = 'https://www.erikunha.dev/links';

function isFinderPattern(modules: readonly (readonly boolean[])[], top: number, left: number) {
  for (let r = 0; r < 7; r++) {
    for (let c = 0; c < 7; c++) {
      const onRing = r === 0 || r === 6 || c === 0 || c === 6;
      const inCore = r >= 2 && r <= 4 && c >= 2 && c <= 4;
      if (modules[top + r]?.[left + c] !== (onRing || inCore)) return false;
    }
  }
  return true;
}

describe('qrMatrix', () => {
  it('produces a square matrix whose size matches its version', () => {
    const { size, version, modules } = qrMatrix(URL_UNDER_TEST);
    expect(size).toBe(17 + version * 4);
    expect(modules).toHaveLength(size);
    for (const row of modules) expect(row).toHaveLength(size);
  });

  it('places the three finder patterns a scanner looks for', () => {
    const { size, modules } = qrMatrix(URL_UNDER_TEST);
    expect(isFinderPattern(modules, 0, 0)).toBe(true);
    expect(isFinderPattern(modules, 0, size - 7)).toBe(true);
    expect(isFinderPattern(modules, size - 7, 0)).toBe(true);
  });

  it('alternates the timing patterns that fix the module grid', () => {
    const { size, modules } = qrMatrix(URL_UNDER_TEST);
    for (let i = 8; i < size - 8; i++) {
      expect(modules[6]?.[i]).toBe(i % 2 === 0);
      expect(modules[i]?.[6]).toBe(i % 2 === 0);
    }
  });

  it('leaves no module undecided: a null module renders as a hole', () => {
    const { modules } = qrMatrix(URL_UNDER_TEST);
    for (const row of modules) for (const m of row) expect(typeof m).toBe('boolean');
  });

  it('is deterministic, so the server-rendered markup is stable across builds', () => {
    expect(qrMatrix(URL_UNDER_TEST)).toEqual(qrMatrix(URL_UNDER_TEST));
  });

  it('encodes different payloads differently', () => {
    expect(qrMatrix('https://a.example').modules).not.toEqual(
      qrMatrix('https://b.example').modules,
    );
  });

  it('refuses a payload beyond the supported versions instead of emitting a corrupt code', () => {
    expect(() => qrMatrix('x'.repeat(400))).toThrow(/too long/i);
  });
});

describe('qrSvgPath', () => {
  it('emits one move-and-draw per dark module', () => {
    const { modules } = qrMatrix(URL_UNDER_TEST);
    const dark = modules.flat().filter(Boolean).length;
    expect(qrSvgPath(qrMatrix(URL_UNDER_TEST)).match(/M/g) ?? []).toHaveLength(dark);
  });

  it('offsets by the quiet zone so the code is not flush against the border', () => {
    expect(qrSvgPath(qrMatrix(URL_UNDER_TEST), 4).startsWith('M4')).toBe(true);
  });
});

describe('qrMatrix byte capacity at level M (ISO/IEC 18004 Table 7)', () => {
  it.each([14, 26, 42, 62, 84, 106, 122, 152, 180].map((bytes, index) => [index + 1, bytes]))(
    'holds in version %s a payload of %s bytes, and one byte more moves up a version',
    (version, bytes) => {
      expect(qrMatrix('x'.repeat(bytes)).version).toBe(version);
      expect(qrMatrix('x'.repeat(bytes + 1)).version).toBe(version + 1);
    },
  );

  it('takes 213 bytes in version 10 and refuses 214', () => {
    expect(qrMatrix('x'.repeat(213)).version).toBe(10);
    expect(() => qrMatrix('x'.repeat(214))).toThrow(/214 bytes is too long for versions 1-10/);
  });
});

describe('qrSvgPath geometry', () => {
  const corner = {
    version: 1,
    size: 2,
    modules: [
      [true, false],
      [false, true],
    ],
  };

  it.each([
    [undefined, 'M0 0h1v1h-1zM1 1h1v1h-1z'],
    [4, 'M4 4h1v1h-1zM5 5h1v1h-1z'],
  ])('draws each dark module as a unit square at quiet zone %s', (quietZone, path) => {
    expect(qrSvgPath(corner, quietZone)).toBe(path);
  });
});
