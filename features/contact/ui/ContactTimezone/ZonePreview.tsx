import type { TimezonePanelCopy } from '@/content/contact';
import { fillCopy } from '@/content/contact-phrases';
import { utcDay } from '@/lib/time/time';
import { computeOverlap } from '@/lib/timezone/overlap';
import type { Place } from '@/lib/timezone/place-lookup';
import {
  ERIK_TIME_ZONE,
  formatClock,
  formatUtcOffset,
  wallTime,
  zoneOffsetMinutes,
} from '@/lib/timezone/zones';

const SIGN_END = 'UTC+'.length;
const OFFSET_PREFIX_END = 'UTC'.length;
const FIRST_BAR_HOUR = 9;
const LAST_BAR_HOUR = 18;

export const gapMinutes = (zone: string, at: Date) =>
  zoneOffsetMinutes(zone, at) - zoneOffsetMinutes(ERIK_TIME_ZONE, at);

const span = (minutes: number) => formatUtcOffset(minutes).slice(SIGN_END);

export const shortGap = (minutes: number) =>
  `${minutes === 0 ? 0 : formatUtcOffset(minutes).slice(OFFSET_PREFIX_END)} h`;

export function longGap({ preview }: TimezonePanelCopy, minutes: number) {
  if (minutes === 0) return preview.same;
  return fillCopy(minutes > 0 ? preview.ahead : preview.behind, { gap: `${span(minutes)} h` });
}

function dayWord({ preview }: TimezonePanelCopy, zone: string, at: Date) {
  const there = utcDay(wallTime(zone, at));
  const here = utcDay(wallTime(ERIK_TIME_ZONE, at));
  if (there === here) return preview.today;
  return there > here ? preview.tomorrow : preview.yesterday;
}

export function ZonePreview({
  copy,
  place,
  now,
  onUse,
}: {
  copy: TimezonePanelCopy;
  place: Place;
  now: Date;
  onUse: () => void;
}) {
  const gap = gapMinutes(place.zone, now);
  const overlap = computeOverlap(place.zone, now);
  return (
    <div className="ctz-preview">
      <p className="ctz-preview-city">{place.city}</p>
      <p className="ctz-preview-now">
        <span className="ctz-preview-time">{formatClock(place.zone, now, false)}</span>{' '}
        <span>{dayWord(copy, place.zone, now)}</span>
      </p>
      <p className="ctz-preview-gap">{longGap(copy, gap)}</p>
      <p className="ctz-preview-country">{place.country}</p>
      <div className="ctz-shared">
        <p>
          <b>{`${overlap.hours} h`}</b> {copy.preview.shared}
        </p>
        <div className="ctz-bar" aria-hidden="true">
          {overlap.cells.both.slice(FIRST_BAR_HOUR, LAST_BAR_HOUR).map((on, hour) => (
            // biome-ignore lint/suspicious/noArrayIndexKey: the index is the hour, which is the identity of the cell
            <i key={hour} data-on={on} />
          ))}
        </div>
        <p className="ctz-scale" aria-hidden="true">
          <span>0{FIRST_BAR_HOUR}h</span>
          <span>{LAST_BAR_HOUR}h</span>
        </p>
      </div>
      <button type="button" className="ctz-use" tabIndex={-1} onClick={onUse}>
        {copy.preview.use} <span className="ctz-use-this">{copy.preview.useThis}</span>
        <span className="ctz-use-city">{place.city}</span>
      </button>
    </div>
  );
}
