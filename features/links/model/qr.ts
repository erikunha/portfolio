export type QrMatrix = {
  version: number;
  size: number;
  modules: boolean[][];
};

const MAX_VERSION = 10;
const MIN_VERSION = 1;
const MODULES_PER_VERSION = 4;
const BASE_SIZE = 17;
const BYTE_MODE_INDICATOR = 4;
const BYTE_MODE_BITS = 4;
const SHORT_COUNT_BITS = 8;
const LONG_COUNT_BITS = 16;
const LONG_COUNT_FROM_VERSION = 10;
const TERMINATOR_BITS = 4;
const PAD_CODEWORD_FIRST = 0xec;
const PAD_CODEWORD_SECOND = 0x11;
const PAD_CODEWORDS = [PAD_CODEWORD_FIRST, PAD_CODEWORD_SECOND] as const;
const BITS_PER_BYTE = 8;
const TOP_BIT = BITS_PER_BYTE - 1;
const GF_PRIMITIVE = 0x11d;
const GF_SIZE = 256;
const GF_ORDER = 255;
const FINDER_SIZE = 7;
const FINDER_LAST = FINDER_SIZE - 1;
const FINDER_CORE_FIRST = 2;
const FINDER_CORE_LAST = FINDER_LAST - FINDER_CORE_FIRST;
const FINDER_ZONE = FINDER_SIZE + 1;
const TIMING_LINE = 6;
const FORMAT_LINE = 8;
const ALIGNMENT_RADIUS = 2;
const FORMAT_BITS = 15;
const VERSION_INFO_BITS = 18;
const VERSION_INFO_FROM = 7;
const VERSION_INFO_SPAN = 3;
const VERSION_INFO_INSET = FINDER_ZONE + VERSION_INFO_SPAN;
const DATA_COLUMN_WIDTH = 2;
const MASK_CYCLE = 3;
const PENALTY_BLOCK = 3;
const PENALTY_RUN = 3;
const PENALTY_RUN_EXTRA = 1;
const PENALTY_RUN_LENGTH = 5;

type BlockGroup = { blocks: number; dataCodewords: number };
type VersionSpec = { ecPerBlock: number; groups: readonly BlockGroup[] };

const VERSION_SPECS: Record<number, VersionSpec> = {
  1: { ecPerBlock: 10, groups: [{ blocks: 1, dataCodewords: 16 }] },
  2: { ecPerBlock: 16, groups: [{ blocks: 1, dataCodewords: 28 }] },
  3: { ecPerBlock: 26, groups: [{ blocks: 1, dataCodewords: 44 }] },
  4: { ecPerBlock: 18, groups: [{ blocks: 2, dataCodewords: 32 }] },
  5: { ecPerBlock: 24, groups: [{ blocks: 2, dataCodewords: 43 }] },
  6: { ecPerBlock: 16, groups: [{ blocks: 4, dataCodewords: 27 }] },
  7: { ecPerBlock: 18, groups: [{ blocks: 4, dataCodewords: 31 }] },
  8: {
    ecPerBlock: 22,
    groups: [
      { blocks: 2, dataCodewords: 38 },
      { blocks: 2, dataCodewords: 39 },
    ],
  },
  9: {
    ecPerBlock: 22,
    groups: [
      { blocks: 3, dataCodewords: 36 },
      { blocks: 2, dataCodewords: 37 },
    ],
  },
  10: {
    ecPerBlock: 26,
    groups: [
      { blocks: 4, dataCodewords: 43 },
      { blocks: 1, dataCodewords: 44 },
    ],
  },
};

const ALIGNMENT_CENTERS: Record<number, Readonly<Record<string, number>>> = {
  1: {},
  2: { first: TIMING_LINE, last: 18 },
  3: { first: TIMING_LINE, last: 22 },
  4: { first: TIMING_LINE, last: 26 },
  5: { first: TIMING_LINE, last: 30 },
  6: { first: TIMING_LINE, last: 34 },
  7: { first: TIMING_LINE, middle: 22, last: 38 },
  8: { first: TIMING_LINE, middle: 24, last: 42 },
  9: { first: TIMING_LINE, middle: 26, last: 46 },
  10: { first: TIMING_LINE, middle: 28, last: 50 },
};

const FORMAT_INFO_EC_M: readonly string[] = [
  '101010000010010',
  '101000100100101',
  '101111001111100',
  '101101101001011',
  '100010111111001',
  '100000011001110',
  '100111110010111',
  '100101010100000',
];

const VERSION_INFO: Record<number, string> = {
  7: '000111110010010100',
  8: '001000010110111100',
  9: '001001101010011001',
  10: '001010010011010011',
};

const EXP = new Array<number>(GF_SIZE);
const LOG = new Array<number>(GF_SIZE);
{
  let x = 1;
  for (let i = 0; i < GF_ORDER; i++) {
    EXP[i] = x;
    LOG[x] = i;
    x <<= 1;
    if (x & GF_SIZE) x ^= GF_PRIMITIVE;
  }
  EXP[GF_ORDER] = EXP[0] as number;
}

function gfMul(a: number, b: number): number {
  if (a === 0 || b === 0) return 0;
  return EXP[((LOG[a] as number) + (LOG[b] as number)) % GF_ORDER] as number;
}

function generatorPoly(degree: number): number[] {
  let poly = [1];
  for (let i = 0; i < degree; i++) {
    const term = [1, EXP[i] as number];
    const next = new Array<number>(poly.length + 1).fill(0);
    for (let a = 0; a < poly.length; a++) {
      for (let b = 0; b < term.length; b++) {
        next[a + b] = (next[a + b] as number) ^ gfMul(poly[a] as number, term[b] as number);
      }
    }
    poly = next;
  }
  return poly;
}

function reedSolomon(data: readonly number[], degree: number): number[] {
  const gen = generatorPoly(degree);
  const ec = new Array<number>(degree).fill(0);
  for (const d of data) {
    const factor = d ^ (ec[0] as number);
    ec.shift();
    ec.push(0);
    if (factor === 0) continue;
    for (let i = 0; i < degree; i++) {
      ec[i] = (ec[i] as number) ^ gfMul(gen[i + 1] as number, factor);
    }
  }
  return ec;
}

function selectVersion(byteLength: number) {
  for (let version = MIN_VERSION; version <= MAX_VERSION; version++) {
    const spec = VERSION_SPECS[version];
    if (!spec) continue;
    const dataCodewords = spec.groups.reduce(
      (total, group) => total + group.blocks * group.dataCodewords,
      0,
    );
    const countBits = version < LONG_COUNT_FROM_VERSION ? SHORT_COUNT_BITS : LONG_COUNT_BITS;
    if (BYTE_MODE_BITS + countBits + byteLength * BITS_PER_BYTE <= dataCodewords * BITS_PER_BYTE) {
      return { version, spec, dataCodewords, countBits };
    }
  }
  throw new Error(
    `QR: payload of ${byteLength} bytes is too long for versions ${MIN_VERSION}-${MAX_VERSION}`,
  );
}

function encodeData(bytes: readonly number[], countBits: number, dataCodewords: number): number[] {
  const bits: number[] = [];
  const push = (value: number, length: number) => {
    for (let i = length - 1; i >= 0; i--) bits.push((value >> i) & 1);
  };
  push(BYTE_MODE_INDICATOR, BYTE_MODE_BITS);
  push(bytes.length, countBits);
  for (const byte of bytes) push(byte, BITS_PER_BYTE);

  const capacityBits = dataCodewords * BITS_PER_BYTE;
  for (let i = 0; i < TERMINATOR_BITS && bits.length < capacityBits; i++) bits.push(0);
  while (bits.length % BITS_PER_BYTE !== 0) bits.push(0);

  const codewords: number[] = [];
  for (let i = 0; i < bits.length; i += BITS_PER_BYTE) {
    codewords.push(Number.parseInt(bits.slice(i, i + BITS_PER_BYTE).join(''), 2));
  }
  let padIndex = 0;
  while (codewords.length < dataCodewords) {
    codewords.push(PAD_CODEWORDS[padIndex++ % PAD_CODEWORDS.length] as number);
  }
  return codewords;
}

function interleaveBlocks(codewords: readonly number[], spec: VersionSpec): number[] {
  const blocks: { data: number[]; ec: number[] }[] = [];
  let cursor = 0;
  for (const group of spec.groups) {
    for (let i = 0; i < group.blocks; i++) {
      const chunk = codewords.slice(cursor, cursor + group.dataCodewords);
      cursor += group.dataCodewords;
      blocks.push({ data: chunk, ec: reedSolomon(chunk, spec.ecPerBlock) });
    }
  }

  const interleaved: number[] = [];
  const longestBlock = Math.max(...blocks.map((b) => b.data.length));
  for (let i = 0; i < longestBlock; i++) {
    for (const block of blocks) {
      const value = block.data[i];
      if (value !== undefined) interleaved.push(value);
    }
  }
  for (let i = 0; i < spec.ecPerBlock; i++) {
    for (const block of blocks) interleaved.push(block.ec[i] as number);
  }
  return interleaved;
}

function buildCodewords(text: string): { version: number; data: number[] } {
  const bytes = Array.from(new TextEncoder().encode(text));
  const { version, spec, dataCodewords, countBits } = selectVersion(bytes.length);
  const codewords = encodeData(bytes, countBits, dataCodewords);
  return { version, data: interleaveBlocks(codewords, spec) };
}

const MASKS: readonly ((row: number, col: number) => boolean)[] = [
  (row, col) => (row + col) % 2 === 0,
  (row) => row % 2 === 0,
  (_row, col) => col % MASK_CYCLE === 0,
  (row, col) => (row + col) % MASK_CYCLE === 0,
  (row, col) => (Math.floor(row / 2) + Math.floor(col / MASK_CYCLE)) % 2 === 0,
  (row, col) => ((row * col) % 2) + ((row * col) % MASK_CYCLE) === 0,
  (row, col) => (((row * col) % 2) + ((row * col) % MASK_CYCLE)) % 2 === 0,
  (row, col) => (((row * col) % MASK_CYCLE) + ((row + col) % 2)) % 2 === 0,
];

function createGrid(size: number) {
  const cells: (boolean | null)[][] = Array.from({ length: size }, () =>
    new Array<boolean | null>(size).fill(null),
  );
  const set = (row: number, col: number, value: boolean) => {
    if (row < 0 || row >= size || col < 0 || col >= size) return;
    (cells[row] as (boolean | null)[])[col] = value;
  };
  const at = (row: number, col: number): boolean | null =>
    (cells[row] as (boolean | null)[] | undefined)?.[col] ?? null;
  return { size, cells, set, at };
}

type Grid = ReturnType<typeof createGrid>;

function isFinderDark(r: number, c: number): boolean {
  const onSide = r >= 0 && r <= FINDER_LAST && (c === 0 || c === FINDER_LAST);
  const onCap = c >= 0 && c <= FINDER_LAST && (r === 0 || r === FINDER_LAST);
  const inCore =
    r >= FINDER_CORE_FIRST &&
    r <= FINDER_CORE_LAST &&
    c >= FINDER_CORE_FIRST &&
    c <= FINDER_CORE_LAST;
  return onSide || onCap || inCore;
}

function drawFinder({ set }: Grid, top: number, left: number) {
  for (let r = -1; r <= FINDER_SIZE; r++) {
    for (let c = -1; c <= FINDER_SIZE; c++) set(top + r, left + c, isFinderDark(r, c));
  }
}

function drawTiming({ size, set, at }: Grid) {
  for (let r = FINDER_ZONE; r < size - FINDER_ZONE; r++) {
    if (at(r, TIMING_LINE) === null) set(r, TIMING_LINE, r % 2 === 0);
  }
  for (let c = FINDER_ZONE; c < size - FINDER_ZONE; c++) {
    if (at(TIMING_LINE, c) === null) set(TIMING_LINE, c, c % 2 === 0);
  }
}

function drawAlignmentPattern({ set }: Grid, row: number, col: number) {
  for (let r = -ALIGNMENT_RADIUS; r <= ALIGNMENT_RADIUS; r++) {
    for (let c = -ALIGNMENT_RADIUS; c <= ALIGNMENT_RADIUS; c++) {
      const onRing =
        Math.abs(r) === ALIGNMENT_RADIUS ||
        Math.abs(c) === ALIGNMENT_RADIUS ||
        (r === 0 && c === 0);
      set(row + r, col + c, onRing);
    }
  }
}

function drawAlignment(grid: Grid, version: number) {
  const centers = Object.values(ALIGNMENT_CENTERS[version] ?? {});
  for (const row of centers) {
    for (const col of centers) {
      if (grid.at(row, col) === null) drawAlignmentPattern(grid, row, col);
    }
  }
}

function drawVersionInfo({ size, set }: Grid, version: number) {
  if (version < VERSION_INFO_FROM) return;
  const info = Number.parseInt(VERSION_INFO[version] as string, 2);
  for (let i = 0; i < VERSION_INFO_BITS; i++) {
    const on = ((info >> i) & 1) === 1;
    const across = Math.floor(i / VERSION_INFO_SPAN);
    const along = (i % VERSION_INFO_SPAN) + size - VERSION_INFO_INSET;
    set(across, along, on);
    set(along, across, on);
  }
}

function drawFormatInfo({ size, set }: Grid, mask: number) {
  const format = Number.parseInt(FORMAT_INFO_EC_M[mask] as string, 2);
  for (let i = 0; i < FORMAT_BITS; i++) {
    const on = ((format >> i) & 1) === 1;
    if (i < TIMING_LINE) set(i, FORMAT_LINE, on);
    else if (i < FINDER_ZONE) set(i + 1, FORMAT_LINE, on);
    else set(size - FORMAT_BITS + i, FORMAT_LINE, on);

    if (i < FINDER_ZONE) set(FORMAT_LINE, size - i - 1, on);
    else if (i === FINDER_ZONE) set(FORMAT_LINE, FINDER_SIZE, on);
    else set(FORMAT_LINE, FORMAT_BITS - i - 1, on);
  }
  set(size - FINDER_ZONE, FORMAT_LINE, true);
}

function drawData({ size, set, at }: Grid, data: readonly number[], mask: number) {
  const masked = MASKS[mask] as (row: number, col: number) => boolean;
  let bitCursor = 0;
  const place = (row: number, col: number) => {
    if (at(row, col) !== null) return;
    const byte = data[Math.floor(bitCursor / BITS_PER_BYTE)];
    const bit = TOP_BIT - (bitCursor % BITS_PER_BYTE);
    const dark = byte !== undefined && ((byte >>> bit) & 1) === 1;
    set(row, col, dark !== masked(row, col));
    bitCursor++;
  };

  let upward = true;
  for (let right = size - 1; right > 0; right -= DATA_COLUMN_WIDTH) {
    if (right === TIMING_LINE) right--;
    for (let step = 0; step < size; step++) {
      const row = upward ? size - 1 - step : step;
      place(row, right);
      place(row, right - 1);
    }
    upward = !upward;
  }
}

function buildMatrix(version: number, data: readonly number[], mask: number): QrMatrix {
  const size = BASE_SIZE + version * MODULES_PER_VERSION;
  const grid = createGrid(size);
  drawFinder(grid, 0, 0);
  drawFinder(grid, size - FINDER_SIZE, 0);
  drawFinder(grid, 0, size - FINDER_SIZE);
  drawTiming(grid);
  drawAlignment(grid, version);
  drawVersionInfo(grid, version);
  drawFormatInfo(grid, mask);
  drawData(grid, data, mask);
  return { version, size, modules: grid.cells as boolean[][] };
}

function blockPenalty({ size, modules }: QrMatrix): number {
  let score = 0;
  for (let r = 0; r < size - 1; r++) {
    for (let c = 0; c < size - 1; c++) {
      const value = modules[r]?.[c];
      if (
        value === modules[r]?.[c + 1] &&
        value === modules[r + 1]?.[c] &&
        value === modules[r + 1]?.[c + 1]
      ) {
        score += PENALTY_BLOCK;
      }
    }
  }
  return score;
}

function runScore(run: number): number {
  if (run === PENALTY_RUN_LENGTH) return PENALTY_RUN;
  return run > PENALTY_RUN_LENGTH ? PENALTY_RUN_EXTRA : 0;
}

function runPenalty(size: number, read: (a: number, b: number) => boolean | undefined): number {
  let score = 0;
  for (let a = 0; a < size; a++) {
    let previous: boolean | undefined;
    let run = 0;
    for (let b = 0; b < size; b++) {
      const value = read(a, b);
      run = value === previous ? run + 1 : 1;
      previous = value;
      score += runScore(run);
    }
  }
  return score;
}

function penalty(matrix: QrMatrix): number {
  const { size, modules } = matrix;
  return (
    blockPenalty(matrix) +
    runPenalty(size, (a, b) => modules[a]?.[b]) +
    runPenalty(size, (a, b) => modules[b]?.[a])
  );
}

export function qrMatrix(text: string): QrMatrix {
  const { version, data } = buildCodewords(text);
  let best: QrMatrix | null = null;
  let bestScore = Number.POSITIVE_INFINITY;
  for (let mask = 0; mask < MASKS.length; mask++) {
    const candidate = buildMatrix(version, data, mask);
    const score = penalty(candidate);
    if (score < bestScore) {
      bestScore = score;
      best = candidate;
    }
  }
  return best as QrMatrix;
}

export function qrSvgPath({ size, modules }: QrMatrix, quietZone = 0): string {
  const segments: string[] = [];
  for (let r = 0; r < size; r++) {
    for (let c = 0; c < size; c++) {
      if (modules[r]?.[c]) segments.push(`M${c + quietZone} ${r + quietZone}h1v1h-1z`);
    }
  }
  return segments.join('');
}
