'use client';

import { Fragment, useMemo, useRef, useState } from 'react';
import { StatusDot } from '@/components/StatusDot';
import type { ContactContent } from '@/content/contact';
import { contactHoursPhrase, fillCopy } from '@/content/contact-phrases';
import { ERIK_PIN, WORLD_MAP_GRID, WORLD_MAP_LAND } from '@/content/world-map';
import { useAnnouncer } from '@/lib/hooks/use-announcer.client';
import { HOURS_PER_DAY, MINUTES_PER_HOUR, MS_PER_MINUTE, MS_PER_SECOND } from '@/lib/time/time';
import { buildLandPaths } from '@/lib/timezone/land-paths';
import { computeOverlap, erikAvailability, layoutPins } from '@/lib/timezone/overlap';
import { detectTimeZone, ERIK_TIME_ZONE, formatClock, zonePlace } from '@/lib/timezone/zones';
import { BannerFrame } from './BannerFrame';
import { ClockPairFrame } from './ClockPairFrame';
import { ContactTimezoneMap } from './ContactTimezoneMap';
import { ProposeSlot } from './ProposeSlot.client';
import { useNow, usePanelActive } from './useClock.client';
import { ZoneCombobox } from './ZoneCombobox';

type TimezoneCopy = ContactContent['timezone'];
const ROW_KEYS = ['erik', 'you', 'both'] as const;
const ZONE_SLOT = '{zone}';
const ZONE_SEGMENTS = /[^/]+\/?/g;
const HOURS = Array.from({ length: HOURS_PER_DAY }, (_, hour) => hour);

function ClockPair({ copy, active, zone }: { copy: TimezoneCopy; active: boolean; zone: string }) {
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

export function ContactTimezone({ copy }: { copy: TimezoneCopy }) {
  const rootRef = useRef<HTMLDivElement>(null);
  const active = usePanelActive(rootRef);
  const clockNow = useNow(active, MS_PER_MINUTE);
  const [autoZone] = useState(detectTimeZone);
  const [zone, setZone] = useState(autoZone);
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
  const place = zonePlace(zone, copy.places);
  const preposition = place.in ?? copy.location.in;
  const layout = layoutPins(place.pin);

  const erikTime = formatClock(ERIK_TIME_ZONE, at, false);
  const youTime = formatClock(zone, at, false);
  const [detectedLead, detectedTail] = (
    zone === autoZone ? copy.location.detectedAuto : copy.location.detectedManual
  ).split(ZONE_SLOT);
  const overlapPhrase = contactHoursPhrase(copy.hours, overlap.hours);
  const slot = overlap.bestSlot;
  const slotLine = slot
    ? fillCopy(slot.you === slot.erik ? copy.propose.sameZoneLine : copy.propose.line, {
        you: slot.you,
        city: place.city,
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
            in: preposition,
            place: place.name,
            overlap: overlapPhrase,
          }),
          layout,
          erik: {
            caption: fillCopy(copy.map.erikLabel, { code: ERIK_PIN.code }),
            time: erikTime,
          },
          you: place.pin
            ? { caption: fillCopy(copy.map.youLabel, { code: place.pin.code }), time: youTime }
            : null,
        }}
      />

      <div className="ctz-location">
        <p className="ctz-youare" data-testid="ctz-youare">
          {fillCopy(copy.location.youAre, { in: preposition })}{' '}
          <strong className="ctz-place" data-testid="ctz-place">
            {place.name}
          </strong>
        </p>
        <p className="ctz-detected" data-testid="ctz-detected">
          {detectedLead}
          {(zone.match(ZONE_SEGMENTS) ?? [zone]).map((part) => (
            <Fragment key={part}>
              {part}
              <wbr />
            </Fragment>
          ))}
          {detectedTail}
        </p>
        <ZoneCombobox
          copy={copy}
          now={at}
          onSelect={(picked) => {
            setZone(picked);
            announce(
              fillCopy(copy.announce, {
                place: zonePlace(picked, copy.places).name,
                erik: erikTime,
                you: formatClock(picked, at, false),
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
