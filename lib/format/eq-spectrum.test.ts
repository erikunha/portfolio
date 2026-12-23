import { beforeEach, describe, expect, it } from 'vitest';
import { guitarRig } from '@/content/guitar-rig';
import type { EqBand, EqSpectrum } from '@/content/schemas';
import { SITE_LOCALE } from '@/content/site-locale';

const { bands, freqRange } = guitarRig[SITE_LOCALE.en].eqSpectrum;
const FLAT_TOLERANCE_DB = 0.05;
const POINT_PATTERN = /[ML]\s*[\d.]+\s+[\d.]+/g;

let buildEqSpectrum: typeof import('./eq-spectrum')['buildEqSpectrum'];
let eqGainDb: typeof import('./eq-spectrum')['eqGainDb'];

beforeEach(async () => {
  ({ buildEqSpectrum, eqGainDb } = await import('./eq-spectrum'));
});

describe('eqGainDb', () => {
  it('cuts below the high-pass corner and below the low-pass roll-off', () => {
    expect(eqGainDb(bands, freqRange.minHz)).toBeLessThan(eqGainDb(bands, 1000));
    expect(eqGainDb(bands, freqRange.maxHz)).toBeLessThan(eqGainDb(bands, 1000));
  });

  it('boosts at the presence peak and cuts at the low-mid notch', () => {
    expect(eqGainDb(bands, 2800)).toBeGreaterThan(0);
    expect(eqGainDb(bands, 400)).toBeLessThan(0);
  });

  it('stays flat in the passband with no band in reach', () => {
    expect(Math.abs(eqGainDb([], 1000))).toBeLessThan(FLAT_TOLERANCE_DB);
  });
});

describe('buildEqSpectrum', () => {
  let spectrum: ReturnType<typeof buildEqSpectrum>;

  beforeEach(() => {
    spectrum = buildEqSpectrum(guitarRig[SITE_LOCALE.en].eqSpectrum);
  });

  it('builds one bar per configured spectrum bin', () => {
    expect(spectrum.bars).toHaveLength(guitarRig[SITE_LOCALE.en].eqSpectrum.barCount);
    for (const bar of spectrum.bars) {
      expect(bar.heightPct).toBeGreaterThan(0);
      expect(bar.heightPct).toBeLessThanOrEqual(100);
      expect(bar.cycleBeats).toBeGreaterThanOrEqual(1);
    }
  });

  it('shapes the bars with the EQ: presence region is taller than the sub region', () => {
    const { bars } = spectrum;
    const subHeights = bars.slice(0, 4).map((bar) => bar.heightPct);
    const presenceIndex = Math.round(
      bars.length *
        (Math.log(2800 / freqRange.minHz) / Math.log(freqRange.maxHz / freqRange.minHz)),
    );
    const presenceHeights = bars
      .slice(presenceIndex - 1, presenceIndex + 2)
      .map((bar) => bar.heightPct);
    expect(Math.min(...presenceHeights)).toBeGreaterThan(Math.max(...subHeights));
  });

  it('derives the groove from the BPM and desynchronises the bars', () => {
    expect(spectrum.beatSeconds).toBeCloseTo(60 / guitarRig[SITE_LOCALE.en].eqSpectrum.bpm, 5);
    expect(new Set(spectrum.bars.map((bar) => bar.delaySeconds)).size).toBeGreaterThan(3);
  });

  it('draws the curve as one polyline whose y falls where gain rises', () => {
    const points = spectrum.curvePath.match(POINT_PATTERN) ?? [];
    expect(points.length).toBeGreaterThan(50);
    const yAt = (index: number) => Number(points[index]?.trim().split(/\s+/).pop());
    const low = Math.round(points.length * 0.3);
    const presence = Math.round(points.length * 0.68);
    expect(yAt(presence)).toBeLessThan(yAt(low));
  });

  it('places axis labels in frequency order inside the plot', () => {
    const lefts = spectrum.axis.map((tick) => tick.leftPct);
    expect(lefts).toEqual([...lefts].sort((a, b) => a - b));
    expect(lefts[0]).toBeCloseTo(spectrum.insetPct, 5);
    expect(lefts.at(-1)).toBeCloseTo(100 - spectrum.insetPct, 5);
    expect(spectrum.axis.map((tick) => tick.label)).toEqual(
      guitarRig[SITE_LOCALE.en].eqSpectrum.axis.map((tick) => tick.label),
    );
  });

  it('sizes one axis track per tick plus the closing track so ticks sit on their frequency', () => {
    const widths = spectrum.axisTracks.split(' ').map((track) => Number.parseFloat(track));
    expect(spectrum.axisTracks.split(' ').every((track) => track.endsWith('fr'))).toBe(true);
    expect(widths).toHaveLength(spectrum.axis.length + 1);
    expect(widths.reduce((sum, width) => sum + width, 0)).toBeCloseTo(100, 0);
    let boundary = 0;
    for (const [index, tick] of spectrum.axis.entries()) {
      boundary += widths[index] ?? 0;
      expect(boundary).toBeCloseTo(tick.leftPct, 0);
    }
  });

  it('describes every band in the accessible name', () => {
    expect(spectrum.ariaLabel).toContain(guitarRig[SITE_LOCALE.en].eqSpectrum.ariaLabel.prefix);
    expect(spectrum.ariaLabel).toContain('140 Hz');
    expect(spectrum.ariaLabel).toContain('400 Hz');
    expect(spectrum.ariaLabel).toContain('2.8 kHz');
    expect(spectrum.ariaLabel).toContain('9 kHz');
  });
});

const peak = (gainDb: number, freqHz = 400, q = 1): EqBand => ({
  kind: 'peak',
  freqHz,
  gainDb,
  q,
});

const fixture = (bands: EqBand[]): EqSpectrum => ({
  label: 'fixture',
  ariaLabel: {
    prefix: 'P',
    highpass: 'hp {freq}',
    lowpass: 'lp {freq}',
    boost: 'up {gain} at {freq}',
    cut: 'down {gain} at {freq}',
  },
  bpm: 120,
  barCount: 24,
  freqRange: { minHz: 100, maxHz: 1600 },
  bands,
  axis: [
    { freqHz: 100, label: 'a' },
    { freqHz: 400, label: 'b' },
    { freqHz: 1600, label: 'c' },
  ],
});

const curvePoints = (path: string) =>
  path.split(/(?=[ML])/).map((point) => point.slice(1).trim().split(' ').map(Number));

describe('eqGainDb band shapes', () => {
  it.each<[string, EqBand[], number, number]>([
    ['high-pass one octave under', [{ kind: 'highpass', freqHz: 200 }], 100, -12],
    ['high-pass half an octave under', [{ kind: 'highpass', freqHz: 200 }], 200 / Math.SQRT2, -6],
    ['low-pass half an octave over', [{ kind: 'lowpass', freqHz: 200 }], 200 * Math.SQRT2, -4.5],
    ['high-pass above its corner', [{ kind: 'highpass', freqHz: 200 }], 800, 0],
    ['low-pass one octave over', [{ kind: 'lowpass', freqHz: 200 }], 400, -9],
    ['low-pass below its corner', [{ kind: 'lowpass', freqHz: 200 }], 50, 0],
    ['peak at its centre', [peak(6)], 400, 6],
    ['peak q octaves away', [peak(6, 400, 2)], 1600, 6 / Math.E],
    ['ceiling', [peak(9), peak(9)], 400, 12],
    ['floor', [peak(-9), peak(-9)], 400, -14],
  ])('%s', (_label, bands, freqHz, gainDb) => {
    expect(eqGainDb(bands, freqHz)).toBeCloseTo(gainDb, 6);
  });
});

describe('buildEqSpectrum on a four octave range', () => {
  it('names each band by kind, direction and unit', () => {
    const { ariaLabel } = buildEqSpectrum(
      fixture([
        { kind: 'highpass', freqHz: 999 },
        { kind: 'lowpass', freqHz: 1000 },
        peak(-3, 2500),
        peak(0, 400),
      ]),
    );
    expect(ariaLabel).toBe('P: hp 999 Hz, lp 1 kHz, down 3 at 2.5 kHz, up 0 at 400 Hz.');
  });

  it('places ticks, axis tracks and grid columns on a logarithmic scale', () => {
    const built = buildEqSpectrum(fixture([peak(0)]));
    expect(built.axis.map((tick) => tick.leftPct)).toEqual([5, 50, 95]);
    expect(built.axisTracks).toBe('5.00fr 45.00fr 45.00fr 5.00fr');
    expect(built.insetPct).toBe(5);
    expect(built.beatSeconds).toBe(0.5);
    for (const column of ['M50.0 0 V132', 'M500.0 0 V132', 'M950.0 0 V132']) {
      expect(built.gridPath).toContain(column);
    }
  });

  it('draws a flat response along the middle grid row from edge to edge', () => {
    const built = buildEqSpectrum(fixture([peak(0)]));
    const points = curvePoints(built.curvePath);
    expect(points).toHaveLength(101);
    expect(built.curvePath.startsWith('M50.0 ')).toBe(true);
    expect(built.curvePath.replace(/[^ML]/g, '')).toBe(`M${'L'.repeat(100)}`);
    expect(points.at(-1)?.[0]).toBe(950);
    const rows = [...built.gridPath.matchAll(/M0 (\d+) H1000/g)].map((row) => Number(row[1]));
    const [top = 0, middle = 0, bottom = 0] = rows;
    expect(rows).toHaveLength(3);
    expect(top).toBeLessThan(middle);
    expect(bottom - middle).toBe(middle - top);
    expect(new Set(points.map(([, y]) => y))).toEqual(new Set([middle]));
  });

  it('raises the curve for a boost and lowers it for a cut', () => {
    const middleY = (gainDb: number) =>
      curvePoints(buildEqSpectrum(fixture([peak(gainDb)])).curvePath)[50]?.[1] ?? 0;
    expect(middleY(12)).toBeLessThan(middleY(0) - 30);
    expect(middleY(-12)).toBeGreaterThan(middleY(0) + 30);
  });

  it('keeps every bar visible and lets gain and ripple only add height', () => {
    const heights = (gainDb: number) =>
      buildEqSpectrum(fixture([peak(gainDb, 400, 100)])).bars.map((bar) => bar.heightPct);
    const flat = heights(0);
    for (const height of flat) expect(height).toBeGreaterThanOrEqual(flat[0] ?? 0);
    expect(new Set(flat).size).toBeGreaterThan(1);
    for (const [index, height] of heights(6).entries()) {
      expect(height).toBeGreaterThan(flat[index] ?? 0);
    }
    for (const height of heights(-14)) {
      expect(height).toBeGreaterThan(0);
      expect(height).toBeLessThan(Math.min(...flat));
    }
  });

  it('staggers neighbouring bars within a short delay and a three step cycle', () => {
    const { bars } = buildEqSpectrum(fixture([peak(0)]));
    for (const [index, bar] of bars.entries()) {
      expect(bar.delaySeconds).toBeGreaterThanOrEqual(0);
      expect(bar.delaySeconds).toBeLessThan(1.21);
      expect(bar.delaySeconds).not.toBe(bars[index + 1]?.delaySeconds);
      expect([1, 2, 3]).toContain(bar.cycleBeats);
    }
  });
});

describe('eq bar sampling', () => {
  it('reads each bar at the middle of its own slice of the range', () => {
    const centreOfFirstBar = 100 * 16 ** 0.125;
    const narrow = fixture([peak(12, centreOfFirstBar, 0.1)]);
    const [first = 0, ...others] = buildEqSpectrum({ ...narrow, barCount: 4 }).bars.map(
      (bar) => bar.heightPct,
    );

    expect(first).toBeGreaterThan(Math.max(...others) + 20);
  });
});
