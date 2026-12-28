'use client';

import { useCallback, useMemo, useRef, useState } from 'react';
import { StatusDot } from '@/components/StatusDot';
import type { TimezonePanelCopy } from '@/content/contact';
import { contactHoursPhrase, fillCopy } from '@/content/contact-phrases';
import { ERIK_PIN, WORLD_MAP_GRID, WORLD_MAP_LAND } from '@/content/world-map';
import { useAnnouncer } from '@/lib/hooks/use-announcer.client';
import { HOURS_PER_DAY, MINUTES_PER_HOUR, MS_PER_MINUTE, MS_PER_SECOND } from '@/lib/time/time';
import { buildLandPaths } from '@/lib/timezone/land-paths';
import { computeOverlap, erikAvailability, layoutPins, projectToMap } from '@/lib/timezone/overlap';
import { cityPlace, type Place, placeLabel, zonePlaceName } from '@/lib/timezone/place-lookup';
import {
  detectTimeZone,
  ERIK_TIME_ZONE,
  formatClock,
  formatUtcOffset,
  zoneGeo,
  zoneOffsetMinutes,
} from '@/lib/timezone/zones';
import { BannerFrame } from './BannerFrame';
import { ClockPairFrame } from './ClockPairFrame';
import { ContactTimezoneMap } from './ContactTimezoneMap';
import { ProposeSlot } from './ProposeSlot.client';
import { useCities } from './useCities.client';
import { useNow, usePanelActive } from './useClock.client';
import { ZoneCombobox } from './ZoneCombobox';

const ROW_KEYS = ['erik', 'you', 'both'] as const;
const PLACE_SLOT = '{place}';
const CITY_SLOT = '{city}';
const JOINER = /\s*·\s*$/;
const HOURS = Array.from({ length: HOURS_PER_DAY }, (_, hour) => hour);

function ClockPair({
  copy,
  active,
  zone,
}: {
  copy: TimezonePanelCopy;
  active: boolean;
  zone: string;
}) {
  const now = useNow(active, MS_PER_SECOND);
  return (
    <ClockPairFrame
      live
      copy={copy.clocks}
      erik={formatClock(ERIK_TIME_ZONE, now, true)}
      you={formatClock(zone, now, true)}
    />
  );
}

function labelParts(template: string, city: string) {
  const [lead = ''] = template.split(CITY_SLOT);
  const joiner = JOINER.exec(lead)?.[0] ?? '';
  return { who: lead.slice(0, lead.length - joiner.length), joiner, city };
}

function LocationLine({
  copy,
  picked,
  placeText,
  onRetry,
  onRetryGone,
}: {
  copy: TimezonePanelCopy;
  picked: boolean;
  placeText: string;
  onRetry: (() => void) | null;
  onRetryGone: () => void;
}) {
  const retryRef = useCallback(
    (button: HTMLButtonElement) => () => {
      if (document.activeElement === button) onRetryGone();
    },
    [onRetryGone],
  );
  const { location } = copy;
  const lead = (picked ? location.picked : location.auto).split(PLACE_SLOT)[0];
  return (
    <>
      <p className="ctz-youare" data-testid="ctz-youare">
        {onRetry ? (
          <>
            {location.failed}{' '}
            <button
              ref={retryRef}
              type="button"
              className="ctz-retry"
              onClick={() => {
                onRetryGone();
                onRetry();
              }}
            >
              {location.retry}
            </button>
          </>
        ) : (
          <>
            {lead}
            <strong className="ctz-place" data-testid="ctz-place">
              {placeText}
            </strong>
          </>
        )}
      </p>
      <p
        className="ctz-detected"
        data-testid="ctz-detected"
        data-waiting={placeText && !onRetry ? undefined : true}
      >
        {picked ? location.detectedManual : location.detectedAuto}
      </p>
    </>
  );
}

function visitorPlace(zone: string, place: Place | null, loaded: boolean, at: Date) {
  const known = zoneGeo(zone);
  const offset = formatUtcOffset(zoneOffsetMinutes(zone, at));
  return {
    offset,
    name: place?.city ?? known?.code,
    point: place?.point ?? (known ? projectToMap(known.lat, known.lon) : null),
    text: placeLabel(place) || (loaded ? offset : ''),
  };
}

export function ContactTimezone({ copy }: { copy: TimezonePanelCopy }) {
  const rootRef = useRef<HTMLDivElement>(null);
  const searchRef = useRef<HTMLInputElement>(null);
  const focusSearch = useCallback(() => searchRef.current?.focus(), []);
  const active = usePanelActive(rootRef);
  const clockNow = useNow(active, MS_PER_MINUTE);
  const [autoZone] = useState(detectTimeZone);
  const [picked, setPicked] = useState<Place | null>(null);
  const zone = picked?.zone ?? autoZone;
  const cities = useCities(copy.placeLocale, active);
  const { announce, region: announcerRegion } = useAnnouncer({ 'data-testid': 'ctz-announce' });

  const minute = Math.floor(clockNow.getTime() / MS_PER_MINUTE);
  const at = useMemo(() => new Date(minute * MS_PER_MINUTE), [minute]);

  const land = useMemo(
    () =>
      buildLandPaths(
        WORLD_MAP_LAND,
        WORLD_MAP_GRID,
        at.getUTCHours() + at.getUTCMinutes() / MINUTES_PER_HOUR,
      ),
    [at],
  );
  const availability = erikAvailability(at);
  const overlap = computeOverlap(zone, at);
  const place = picked ?? (cities.file ? zonePlaceName(cities.file, autoZone) : null);
  const you = visitorPlace(zone, place, cities.file !== null, at);
  const layout = layoutPins(you.point);

  const erikTime = formatClock(ERIK_TIME_ZONE, at, false);
  const youTime = formatClock(zone, at, false);
  const overlapPhrase = contactHoursPhrase(copy.hours, overlap.hours);
  const slot = overlap.bestSlot;
  const slotLine = slot
    ? fillCopy(slot.you === slot.erik ? copy.propose.sameZoneLine : copy.propose.line, {
        you: slot.you,
        city: place?.city ?? you.offset,
        erik: slot.erik,
      })
    : null;

  return (
    <div
      className="ctz"
      ref={rootRef}
      data-picked={zone !== autoZone || undefined}
      data-testid="contact-timezone"
    >
      <div className="ctz-status" data-online={availability.online} data-testid="ctz-status">
        <BannerFrame copy={copy}>
          <StatusDot className="ctz-dot" blink={availability.online} />
          {availability.online
            ? copy.status.online
            : fillCopy(copy.status.offHours, { hours: availability.hoursUntilBack })}
        </BannerFrame>
        <ClockPair copy={copy} active={active} zone={zone} />
      </div>

      <ContactTimezoneMap
        paths={land}
        erikPin={layout.erik}
        live={{
          ariaLabel: fillCopy(copy.map.ariaLabel, {
            erikPlace: copy.map.erikPlace,
            place: you.text || you.offset,
            overlap: overlapPhrase,
          }),
          layout,
          erik: {
            ...labelParts(copy.map.erikLabel, ERIK_PIN.place),
            time: erikTime,
          },
          you: you.name ? { ...labelParts(copy.map.youLabel, you.name), time: youTime } : null,
        }}
      />

      <div className="ctz-location">
        <LocationLine
          copy={copy}
          picked={picked !== null}
          placeText={you.text}
          onRetry={cities.failed && !cities.file ? cities.load : null}
          onRetryGone={focusSearch}
        />
        <ZoneCombobox
          copy={copy}
          cities={cities}
          home={autoZone}
          located={place?.id}
          inputRef={searchRef}
          now={at}
          onSelect={(id) => {
            const chosen = cities.file ? cityPlace(cities.file, id) : null;
            if (!chosen) return;
            setPicked(chosen);
            announce(
              fillCopy(copy.announce, {
                place: placeLabel(chosen),
                erik: erikTime,
                you: formatClock(chosen.zone, at, false),
              }),
            );
          }}
        />
      </div>

      <div className="ctz-rows" aria-hidden="true" data-testid="ctz-rows">
        {ROW_KEYS.map((row) => (
          <div className="ctz-row" data-row={row} data-testid={`ctz-row-${row}`} key={row}>
            <span className="ctz-row-label">{copy.rows[row]}</span>
            <div className="ctz-cells">
              {HOURS.map((hour) => (
                <span
                  className="ctz-cell"
                  data-testid="ctz-cell"
                  data-on={overlap.cells[row][hour]}
                  data-now={hour === overlap.currentHour ? '' : undefined}
                  key={hour}
                />
              ))}
            </div>
          </div>
        ))}
        <div className="ctz-axis" data-testid="ctz-axis">
          {copy.axis.map((label) => (
            <span key={label}>{label}</span>
          ))}
        </div>
      </div>

      <ProposeSlot key={zone} copy={copy} slot={overlap.bestSlot} slotLine={slotLine} />

      <p className="ctz-overlap" data-testid="ctz-overlap">
        {overlap.window ? (
          <>
            <strong className="ctz-overlap-hours">
              {fillCopy(copy.overlap.summary, { hours: overlapPhrase })}
            </strong>
            {copy.overlap.separator}
            {fillCopy(copy.overlap.range, overlap.window)}
          </>
        ) : (
          copy.overlap.none
        )}
      </p>

      {announcerRegion}
    </div>
  );
}
