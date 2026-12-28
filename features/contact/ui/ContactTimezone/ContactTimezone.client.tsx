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
import {
  cityPlace,
  type Place,
  type PlaceFile,
  placeLabel,
  zonePlaceName,
} from '@/lib/timezone/place-lookup';
import { currentZone } from '@/lib/timezone/usable-places';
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
  you,
}: {
  copy: TimezonePanelCopy;
  active: boolean;
  zone: string;
  you: string;
}) {
  const now = useNow(active, MS_PER_SECOND);
  return (
    <ClockPairFrame
      live
      copy={{ ...copy.clocks, you }}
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
  lead,
  zoneText,
  note,
  onRetry,
  onRetryGone,
}: {
  copy: TimezonePanelCopy;
  lead: string;
  zoneText: string;
  note: string;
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
  return (
    <>
      <p className="ctz-youare" data-testid="ctz-youare">
        {onRetry ? (
          location.failed
        ) : (
          <>
            {lead.split(PLACE_SLOT)[0]}
            <strong className="ctz-place" data-testid="ctz-place">
              {zoneText}
            </strong>
          </>
        )}
      </p>
      <p
        className="ctz-detected"
        data-testid="ctz-detected"
        data-waiting={zoneText || onRetry ? undefined : true}
      >
        {onRetry ? (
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
        ) : (
          note
        )}
      </p>
    </>
  );
}

function visitorPlace(zone: string, shown: Place | null, fallback: Place | null, at: Date) {
  const known = zoneGeo(zone);
  const offset = formatUtcOffset(zoneOffsetMinutes(zone, at));
  return {
    offset,
    name: shown?.city ?? offset,
    label: placeLabel(shown) || offset,
    point: (shown ?? fallback)?.point ?? (known ? projectToMap(known.lat, known.lon) : null),
  };
}

function locationNote(copy: TimezonePanelCopy, preview: Place | null, picked: Place | null) {
  const { location, slot } = copy;
  const named = preview ?? picked;
  if (!named) return location.detectedAuto;
  const what = preview ? copy.preview.pending : location.detectedManual;
  return `${placeLabel(named)}${slot.separator}${what}`;
}

function previewPlace(file: PlaceFile | null, id: string | null, picked: Place | null) {
  return file && id && id !== picked?.id ? cityPlace(file, id) : null;
}

const zoneLine = (file: PlaceFile | null, zone: string) => (file ? currentZone(zone) : '');

function panelWords({ location, clocks, preview }: TimezonePanelCopy, previewing: boolean) {
  return previewing
    ? { lead: preview.lead, you: preview.mark, chip: { who: preview.mark } }
    : { lead: location.auto, you: clocks.you, chip: null };
}

export function ContactTimezone({ copy }: { copy: TimezonePanelCopy }) {
  const rootRef = useRef<HTMLDivElement>(null);
  const searchRef = useRef<HTMLInputElement>(null);
  const focusSearch = useCallback(() => searchRef.current?.focus(), []);
  const active = usePanelActive(rootRef);
  const clockNow = useNow(active, MS_PER_MINUTE);
  const [autoZone] = useState(detectTimeZone);
  const [picked, setPicked] = useState<Place | null>(null);
  const [previewId, setPreviewId] = useState<string | null>(null);
  const cities = useCities(copy.placeLocale, active);
  const preview = previewPlace(cities.file, previewId, picked);
  const shown = preview ?? picked;
  const zone = shown?.zone ?? autoZone;
  const chosenZone = picked?.zone ?? autoZone;
  const words = panelWords(copy, preview !== null);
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
  const detected = cities.file ? zonePlaceName(cities.file, autoZone) : null;
  const you = visitorPlace(zone, shown, detected, at);
  const zoneText = zoneLine(cities.file, shown?.zone ?? detected?.zone ?? you.offset);
  const layout = layoutPins(you.point);

  const erikTime = formatClock(ERIK_TIME_ZONE, at, false);
  const youTime = formatClock(zone, at, false);
  const overlapPhrase = contactHoursPhrase(copy.hours, overlap.hours);
  const slot = overlap.bestSlot;
  const slotLine = slot
    ? fillCopy(slot.you === slot.erik ? copy.propose.sameZoneLine : copy.propose.line, {
        you: slot.you,
        city: you.name,
        erik: slot.erik,
      })
    : null;

  return (
    <div
      className="ctz"
      ref={rootRef}
      data-picked={chosenZone !== autoZone || undefined}
      data-preview={preview ? true : undefined}
      data-testid="contact-timezone"
    >
      <div className="ctz-status" data-online={availability.online} data-testid="ctz-status">
        <BannerFrame copy={copy}>
          <StatusDot className="ctz-dot" blink={availability.online} />
          {availability.online
            ? copy.status.online
            : fillCopy(copy.status.offHours, { hours: availability.hoursUntilBack })}
        </BannerFrame>
        <ClockPair copy={copy} active={active} zone={zone} you={words.you} />
      </div>

      <ContactTimezoneMap
        paths={land}
        erikPin={layout.erik}
        live={{
          ariaLabel: fillCopy(copy.map.ariaLabel, {
            erikPlace: copy.map.erikPlace,
            place: you.label,
            overlap: overlapPhrase,
          }),
          layout,
          erik: {
            ...labelParts(copy.map.erikLabel, ERIK_PIN.place),
            time: erikTime,
          },
          you: {
            ...labelParts(copy.map.youLabel, you.name),
            ...words.chip,
            time: youTime,
          },
        }}
      />

      <div className="ctz-location">
        <LocationLine
          copy={copy}
          lead={words.lead}
          zoneText={zoneText}
          note={locationNote(copy, preview, picked)}
          onRetry={cities.failed && !cities.file ? cities.load : null}
          onRetryGone={focusSearch}
        />
        <ZoneCombobox
          copy={copy}
          cities={cities}
          home={autoZone}
          picked={picked !== null}
          inputRef={searchRef}
          now={at}
          onPreview={setPreviewId}
          onReset={() => {
            setPicked(null);
            focusSearch();
            announce(
              fillCopy(copy.announce, {
                place: formatUtcOffset(zoneOffsetMinutes(autoZone, at)),
                erik: erikTime,
                you: formatClock(autoZone, at, false),
              }),
            );
          }}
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

      <ProposeSlot key={chosenZone} copy={copy} slot={overlap.bestSlot} slotLine={slotLine} />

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
