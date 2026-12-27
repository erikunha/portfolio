import { beforeEach, describe, expect, it } from 'vitest';
import { KNOWN_ZONES, WORLD_MAP_GRID } from '@/content/world-map';
import { ERIK_TIME_ZONE } from './zones';

let computeOverlap: typeof import('./overlap')['computeOverlap'];
let erikAvailability: typeof import('./overlap')['erikAvailability'];
let formatMinutesOfDay: typeof import('./overlap')['formatMinutesOfDay'];
let layoutPins: typeof import('./overlap')['layoutPins'];
let MAP_HEIGHT: typeof import('./overlap')['MAP_HEIGHT'];
let MAP_WIDTH: typeof import('./overlap')['MAP_WIDTH'];
let projectToMap: typeof import('./overlap')['projectToMap'];

beforeEach(async () => {
  ({
    computeOverlap,
    erikAvailability,
    formatMinutesOfDay,
    layoutPins,
    MAP_HEIGHT,
    MAP_WIDTH,
    projectToMap,
  } = await import('./overlap'));
});

const JANUARY = new Date('2026-01-15T12:00:00Z');
const JULY = new Date('2026-07-15T12:00:00Z');
const HOURS = 24;

const litHours = (row: readonly boolean[]) => row.flatMap((lit, hour) => (lit ? [hour] : []));
const hoursRange = (from: number, to: number) =>
  Array.from({ length: to - from + 1 }, (_, i) => from + i);

describe('computeOverlap', () => {
  it('overlaps eight full hours with the same zone as Erik', () => {
    const overlap = computeOverlap(ERIK_TIME_ZONE, JANUARY);

    expect(overlap.hours).toBe(8);
    expect(overlap.window).toEqual({ start: '10:00', end: '18:00' });
    expect(litHours(overlap.cells.both)).toEqual(hoursRange(10, 17));
    expect(overlap.bestSlot).toEqual({ you: '10:00', erik: '10:00' });
  });

  it('returns 24 hourly cells per row', () => {
    const { cells } = computeOverlap('Europe/Berlin', JANUARY);

    expect(cells.erik).toHaveLength(HOURS);
    expect(cells.you).toHaveLength(HOURS);
    expect(cells.both).toHaveLength(HOURS);
  });

  it('never lands on the midpoint: a visitor two hours behind gets the first shared half hour', () => {
    const overlap = computeOverlap('America/Bogota', JANUARY);

    expect(overlap.bestSlot?.you, 'the midpoint 12:30 you read as a bug').not.toBe('12:30');
    expect(overlap.bestSlot).toEqual({ you: '09:00', erik: '11:00' });
  });

  it('opens the best slot at the top of Erik window when the visitor shares his zone', () => {
    const overlap = computeOverlap(ERIK_TIME_ZONE, JANUARY);

    expect(overlap.bestSlot).toEqual({ you: '10:00', erik: '10:00' });
  });

  it('marks the visitor working hours in the you row', () => {
    expect(litHours(computeOverlap('Europe/Berlin', JANUARY).cells.you)).toEqual(hoursRange(9, 17));
  });

  it('computes Berlin in winter and the best slot in both zones', () => {
    const overlap = computeOverlap('Europe/Berlin', JANUARY);

    expect(overlap.hours).toBe(4);
    expect(overlap.window).toEqual({ start: '14:00', end: '18:00' });
    expect(litHours(overlap.cells.erik)).toEqual(hoursRange(14, 21));
    expect(litHours(overlap.cells.both)).toEqual(hoursRange(14, 17));
    expect(overlap.bestSlot).toEqual({ you: '14:00', erik: '10:00' });
  });

  it('loses an hour of overlap on the Berlin DST instant', () => {
    const before = computeOverlap('Europe/Berlin', new Date('2026-03-29T00:59:59Z'));
    const after = computeOverlap('Europe/Berlin', new Date('2026-03-29T01:00:00Z'));

    expect(before.hours).toBe(4);
    expect(after.hours).toBe(3);
    expect(after.window).toEqual({ start: '15:00', end: '18:00' });
  });

  it('gains an hour of overlap on the New York DST instant', () => {
    const before = computeOverlap('America/New_York', new Date('2026-03-08T06:59:59Z'));
    const after = computeOverlap('America/New_York', new Date('2026-03-08T07:00:00Z'));

    expect(before.window).toEqual({ start: '09:00', end: '16:00' });
    expect(before.hours).toBe(7);
    expect(after.window).toEqual({ start: '09:00', end: '17:00' });
    expect(after.hours).toBe(8);
  });

  it('computes New York across the seasons', () => {
    expect(computeOverlap('America/New_York', JANUARY).hours).toBe(7);
    expect(computeOverlap('America/New_York', JULY).hours).toBe(8);
  });

  it('overlaps behind Erik: Los Angeles', () => {
    const overlap = computeOverlap('America/Los_Angeles', JANUARY);

    expect(overlap.hours).toBe(4);
    expect(overlap.window).toEqual({ start: '09:00', end: '13:00' });
  });

  it('overlaps ahead of Erik: Dubai', () => {
    const overlap = computeOverlap('Asia/Dubai', JANUARY);

    expect(overlap.hours).toBe(1);
    expect(overlap.window).toEqual({ start: '17:00', end: '18:00' });
  });

  it('keeps half-hour precision for Asia/Tehran', () => {
    const overlap = computeOverlap('Asia/Tehran', JANUARY);

    expect(overlap.hours).toBe(1.5);
    expect(overlap.window).toEqual({ start: '16:30', end: '18:00' });
    expect(overlap.bestSlot).toEqual({ you: '16:30', erik: '10:00' });
    expect(litHours(overlap.cells.both)).toEqual(hoursRange(16, 17));
    expect(litHours(overlap.cells.erik)).toEqual([...hoursRange(16, 23)]);
  });

  it('reports no overlap for Asia/Kathmandu, where Erik starts after the visitor day ends', () => {
    const overlap = computeOverlap('Asia/Kathmandu', JANUARY);

    expect(overlap.hours).toBe(0);
    expect(overlap.window).toBeNull();
    expect(overlap.bestSlot).toBeNull();
  });

  it('reports no overlap for Asia/Tokyo, where the gap is negative', () => {
    const overlap = computeOverlap('Asia/Tokyo', JANUARY);

    expect(overlap.hours).toBe(0);
    expect(overlap.window).toBeNull();
    expect(overlap.bestSlot).toBeNull();
    expect(litHours(overlap.cells.both)).toEqual([]);
    expect(litHours(overlap.cells.you)).toEqual(hoursRange(9, 17));
  });

  it('finds the overlap that wraps to the previous day: Auckland in summer', () => {
    const overlap = computeOverlap('Pacific/Auckland', JANUARY);

    expect(overlap.hours).toBe(1);
    expect(overlap.window).toEqual({ start: '09:00', end: '10:00' });
    expect(overlap.bestSlot).toEqual({ you: '09:00', erik: '17:00' });
  });

  it('drops to zero overlap when Auckland leaves daylight saving', () => {
    expect(computeOverlap('Pacific/Auckland', JULY).hours).toBe(0);
  });

  it('reports the visitor current hour, 0 at local midnight', () => {
    expect(computeOverlap('Europe/Berlin', JANUARY).currentHour).toBe(13);
    expect(computeOverlap('Asia/Kolkata', JANUARY).currentHour).toBe(17);
    expect(computeOverlap(ERIK_TIME_ZONE, new Date('2026-01-15T03:00:00Z')).currentHour).toBe(0);
  });
});

describe('erikAvailability', () => {
  it.each([
    ['2026-01-15T11:59:00Z', false, 2],
    ['2026-01-15T12:00:00Z', false, 1],
    ['2026-01-15T20:59:00Z', true, 0],
    ['2026-01-15T21:00:00Z', false, 16],
    ['2026-01-15T03:00:00Z', false, 10],
    ['2026-01-15T10:30:00Z', false, 3],
  ])('at %s online is %s and back in %i hours', (iso, online, hoursUntilBack) => {
    expect(erikAvailability(new Date(iso))).toEqual({ online, hoursUntilBack });
  });

  it.each([
    ['Saturday at noon', '2026-01-17T15:00:00Z', 46],
    ['Sunday at noon', '2026-01-18T15:00:00Z', 22],
    ['Christmas on a Friday', '2026-12-25T14:00:00Z', 71],
    ['Christmas on a Wednesday', '2030-12-25T14:00:00Z', 23],
    ['New Year on a Friday', '2027-01-01T14:00:00Z', 71],
    ['New Year on a Saturday', '2028-01-01T14:00:00Z', 47],
  ])('is off on %s and counts to the next working day', (_name, iso, hoursUntilBack) => {
    expect(erikAvailability(new Date(iso))).toEqual({ online: false, hoursUntilBack });
  });

  it.each([
    ['a Friday evening', '2026-01-16T21:00:00Z', 64],
    ['the evening before a Christmas on Friday', '2026-12-24T21:00:00Z', 88],
    ['the evening before a New Year on Friday', '2026-12-31T21:00:00Z', 88],
  ])('skips the days off after %s', (_name, iso, hoursUntilBack) => {
    expect(erikAvailability(new Date(iso))).toEqual({ online: false, hoursUntilBack });
  });

  it('fails on a date it cannot read instead of searching for ever', () => {
    expect(() => erikAvailability(new Date(Number.NaN))).toThrow(RangeError);
  });

  it('reads the day in Sao Paulo, not in UTC', () => {
    const sundayNightInSaoPaulo = new Date('2026-01-19T01:00:00Z');
    expect(erikAvailability(sundayNightInSaoPaulo)).toEqual({ online: false, hoursUntilBack: 12 });
  });

  it.each([
    ['Christmas Eve', '2026-12-24T17:00:00Z'],
    ['New Year Eve', '2026-12-31T17:00:00Z'],
    ['Labour Day', '2026-05-01T17:00:00Z'],
    ['Independence Day', '2026-09-07T17:00:00Z'],
  ])('is online on %s when it falls on a weekday', (_name, iso) => {
    expect(erikAvailability(new Date(iso))).toEqual({ online: true, hoursUntilBack: 0 });
  });
});

describe('formatMinutesOfDay', () => {
  it.each([
    [0, '00:00'],
    [570, '09:30'],
    [1440, '00:00'],
    [-390, '17:30'],
  ])('formats %i as %s', (minutes, expected) => {
    expect(formatMinutesOfDay(minutes)).toBe(expected);
  });
});

describe('projectToMap', () => {
  it('maps the grid corners to the map corners', () => {
    expect(MAP_WIDTH).toBe(WORLD_MAP_GRID.columns * WORLD_MAP_GRID.cellPx);
    expect(MAP_HEIGHT).toBe(WORLD_MAP_GRID.rows * WORLD_MAP_GRID.cellPx);
    expect(projectToMap(WORLD_MAP_GRID.topLatitude, -180)).toEqual({ x: 0, y: 0 });
    expect(projectToMap(WORLD_MAP_GRID.bottomLatitude, 180)).toEqual({
      x: MAP_WIDTH,
      y: MAP_HEIGHT,
    });
  });

  it('places Sao Paulo', () => {
    const { x, y } = projectToMap(-23.5, -46.6);

    expect(x).toBeCloseTo(200.1, 5);
    expect(y).toBeCloseTo(161.25, 5);
  });

  it('clamps coordinates outside the grid into the map', () => {
    expect(projectToMap(95, -190)).toEqual({ x: 0, y: 0 });
    expect(projectToMap(-95, 190)).toEqual({ x: MAP_WIDTH, y: MAP_HEIGHT });
  });

  it('keeps every curated zone inside the map', () => {
    for (const [zone, { lat, lon }] of Object.entries(KNOWN_ZONES)) {
      const { x, y } = projectToMap(lat, lon);

      expect(x, `${zone} must project inside the map width`).toBeGreaterThanOrEqual(0);
      expect(x, `${zone} must project inside the map width`).toBeLessThanOrEqual(MAP_WIDTH);
      expect(y, `${zone} must project inside the map height`).toBeGreaterThanOrEqual(0);
      expect(y, `${zone} must project inside the map height`).toBeLessThanOrEqual(MAP_HEIGHT);
    }
  });
});

describe('layoutPins', () => {
  const zone = (name: string) => {
    const geo = KNOWN_ZONES[name];
    if (!geo) throw new Error(`${name} must be curated`);
    return geo;
  };

  it.each([
    ['Europe/Berlin', 'right', 'right'],
    ['Africa/Johannesburg', 'left', 'right'],
    ['Africa/Lagos', 'left', 'right'],
    ['Asia/Tokyo', 'right', 'left'],
    ['Pacific/Auckland', 'left', 'left'],
    ['Australia/Sydney', 'left', 'left'],
    ['America/Los_Angeles', 'right', 'right'],
  ])('opens the labels of %s away from its pin: Erik %s, visitor %s', (name, erik, you) => {
    const layout = layoutPins(zone(name));

    expect(layout.route).not.toBeNull();
    expect([layout.erikSide, layout.visitorSide]).toEqual([erik, you]);
  });

  it('offsets the visitor pin and draws no route when the visitor is at Erik', () => {
    const layout = layoutPins(zone(ERIK_TIME_ZONE));

    expect(layout.near).toBe(true);
    expect(layout.route).toBeNull();
    expect(layout.visitor?.x).toBeCloseTo(layout.erik.x - 14, 5);
    expect(layout.visitor?.y).toBeCloseTo(layout.erik.y - 10, 5);
    expect([layout.erikSide, layout.visitorSide]).toEqual(['right', 'left']);
  });

  it('keeps the route for a near but distinct visitor, with the labels apart: Bogota', () => {
    const layout = layoutPins(zone('America/Bogota'));

    expect(layout.near).toBe(true);
    expect(layout.route).not.toBeNull();
    expect([layout.erikSide, layout.visitorSide]).toEqual(['right', 'left']);
  });

  it('places Erik alone when the visitor zone has no known place', () => {
    expect(layoutPins(null)).toEqual({
      erik: expect.any(Object),
      visitor: null,
      near: false,
      route: null,
      erikSide: 'right',
      visitorSide: 'right',
    });
  });
});

describe('the pins and labels on the map', () => {
  const erikAt = () => layoutPins({ lat: 0, lon: 0 }).erik;
  const coordinates = (x: number, y: number) => ({
    lat:
      WORLD_MAP_GRID.topLatitude -
      (y / MAP_HEIGHT) * (WORLD_MAP_GRID.topLatitude - WORLD_MAP_GRID.bottomLatitude),
    lon: (x / MAP_WIDTH) * 360 - 180,
  });

  it.each([
    ['level with Erik but far to the side', 100, 0],
    ['under Erik but far down', 0, 40],
  ])('leaves a visitor %s where they are', (_, dx, dy) => {
    const erik = erikAt();
    const layout = layoutPins(coordinates(erik.x + dx, erik.y + dy));

    expect(layout.route).not.toBeNull();
    expect(layout.visitor?.x).toBeCloseTo(erik.x + dx);
    expect(layout.visitor?.y).toBeCloseTo(erik.y + dy);
  });

  it('arcs the route above the higher pin, half way between the two', () => {
    const erik = erikAt();
    const { route, visitor } = layoutPins(coordinates(erik.x + 200, erik.y - 80));
    const [fromX, fromY, viaX, viaY, toX, toY] = (route?.match(/-?[\d.]+/g) ?? []).map(Number);

    expect([fromX, fromY]).toEqual([expect.closeTo(erik.x, 1), expect.closeTo(erik.y, 1)]);
    expect([toX, toY]).toEqual([
      expect.closeTo(visitor?.x ?? 0, 1),
      expect.closeTo(visitor?.y ?? 0, 1),
    ]);
    expect(viaX).toBeCloseTo((erik.x + (visitor?.x ?? 0)) / 2, 1);
    expect(viaY).toBeCloseTo((visitor?.y ?? 0) - 50, 1);
  });
});
