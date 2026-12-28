import { type KeyboardEvent, type RefObject, useEffect, useId, useMemo, useState } from 'react';
import type { TimezonePanelCopy } from '@/content/contact';
import { fillCopy } from '@/content/contact-phrases';
import { cityIndex, searchCities } from '@/lib/timezone/city-search';
import { cityPlace, type Place, placeLabel, zonePlaceName } from '@/lib/timezone/place-lookup';
import { formatClock } from '@/lib/timezone/zones';
import type { useCities } from './useCities.client';

const RESULT_LIMIT = 8;
const NO_ACTIVE_OPTION = -1;
const FIRST_OPTION = 0;
const STEP = 1;
const LOADING_LINE_DELAY_MS = 300;
const COUNT_ANNOUNCE_IDLE_MS = 1400;

const KEY = {
  DOWN: 'ArrowDown',
  UP: 'ArrowUp',
  ENTER: 'Enter',
  ESCAPE: 'Escape',
} as const;

function useListbox(count: number) {
  const [open, setOpen] = useState(false);
  const [active, setActive] = useState(NO_ACTIVE_OPTION);
  const last = count - STEP;

  function close() {
    setOpen(false);
    setActive(NO_ACTIVE_OPTION);
  }

  function show() {
    setOpen(true);
    setActive(count > 0 ? FIRST_OPTION : NO_ACTIVE_OPTION);
  }

  function move(delta: number) {
    if (last < FIRST_OPTION) return;
    setOpen(true);
    setActive((current) => {
      if (current === NO_ACTIVE_OPTION) return delta > 0 ? FIRST_OPTION : last;
      return Math.min(last, Math.max(FIRST_OPTION, current + delta));
    });
  }

  return { open, active, setOpen, setActive, close, show, move };
}

type Listbox = ReturnType<typeof useListbox>;

function handleComboKey(
  event: KeyboardEvent<HTMLInputElement>,
  listbox: Listbox,
  choose: (zone: string) => void,
  { chosen, clear }: { chosen: string | undefined; clear: () => void },
) {
  if (event.nativeEvent.isComposing) return;
  if (event.key === KEY.DOWN) {
    event.preventDefault();
    return listbox.open ? listbox.move(STEP) : listbox.show();
  }
  if (event.key === KEY.UP) {
    event.preventDefault();
    return listbox.move(-STEP);
  }
  if (event.key === KEY.ENTER && listbox.open && chosen) {
    event.preventDefault();
    return choose(chosen);
  }
  if (event.key !== KEY.ESCAPE) return;
  if (listbox.open) event.preventDefault();
  else clear();
  listbox.close();
}

function resultText({ search, placeLocale }: TimezonePanelCopy, matches: number, total: number) {
  if (matches === 0) return search.empty;
  const number = new Intl.NumberFormat(placeLocale);
  return fillCopy(matches === total ? search.countAll : search.count, {
    matches: number.format(matches),
    total: number.format(total),
  });
}

function useAnnounced(loading: boolean, loadingText: string, settledText: string) {
  if (loading) return loadingText;
  return settledText;
}

function useAfter(delay: number, waiting: boolean, key: string) {
  const [elapsedKey, setElapsedKey] = useState<string | null>(null);
  useEffect(() => {
    if (!waiting) return;
    const timer = setTimeout(() => setElapsedKey(key), delay);
    return () => {
      clearTimeout(timer);
      setElapsedKey(null);
    };
  }, [delay, waiting, key]);
  return waiting && elapsedKey === key;
}

export function ZoneCombobox({
  copy,
  cities,
  home,
  located,
  inputRef,
  now,
  onSelect,
}: {
  copy: TimezonePanelCopy;
  cities: ReturnType<typeof useCities>;
  home: string;
  located: string | undefined;
  inputRef: RefObject<HTMLInputElement | null>;
  now: Date;
  onSelect: (id: string) => void;
}) {
  const { search } = copy;
  const { file, failed, load } = cities;
  const id = useId();
  const inputId = `${id}-input`;
  const listId = `${id}-list`;
  const optionId = (position: number) => `${id}-option-${position}`;
  const [query, setQuery] = useState('');

  const index = useMemo(() => (file ? cityIndex(file) : null), [file]);
  const homeZone = (file ? zonePlaceName(file, home)?.zone : undefined) ?? home;
  const result = useMemo(
    () =>
      index
        ? searchCities(index, query, RESULT_LIMIT, { home: homeZone, located })
        : { ids: [], total: 0 },
    [index, query, homeZone, located],
  );
  const options = result.ids
    .map((cityId) => (file ? cityPlace(file, cityId) : null))
    .filter((place): place is Place => place !== null);
  const listbox = useListbox(options.length);
  const { open, active } = listbox;

  function choose(cityId: string) {
    setQuery('');
    listbox.close();
    onSelect(cityId);
  }

  function reveal() {
    if (!file) load();
    listbox.setOpen(true);
  }

  const waiting = open && !file && !failed;
  const loading = useAfter(LOADING_LINE_DELAY_MS, waiting, 'loading');
  const total = index?.length ?? 0;
  const countText = file ? resultText(copy, result.total, total) : '';
  const settled = useAfter(
    COUNT_ANNOUNCE_IDLE_MS,
    open && countText !== '',
    `${query} ${countText}`,
  );
  const resting = settled ? countText : '';
  const settledText = failed && !file ? copy.location.failed : resting;
  const announced = useAnnounced(loading, search.loading, settledText);
  const listed = open && options.length > 0;
  const activeId =
    listed && active >= FIRST_OPTION && options[active] ? optionId(active) : undefined;

  useEffect(() => {
    if (activeId) document.getElementById(activeId)?.scrollIntoView({ block: 'nearest' });
  }, [activeId]);

  return (
    <div className="ctz-combobox">
      <label className="ctz-search-label" htmlFor={inputId}>
        {search.label}
      </label>
      <input
        ref={inputRef}
        id={inputId}
        className="ctz-input"
        type="text"
        role="combobox"
        aria-expanded={listed}
        aria-controls={listId}
        aria-autocomplete="list"
        aria-activedescendant={activeId}
        autoComplete="off"
        spellCheck={false}
        placeholder={search.placeholder}
        value={query}
        onFocus={() => {
          if (!file) load();
        }}
        onChange={(event) => {
          setQuery(event.target.value);
          listbox.setOpen(true);
          listbox.setActive(FIRST_OPTION);
        }}
        onClick={reveal}
        onBlur={listbox.close}
        onKeyDown={(event) =>
          handleComboKey(event, listbox, choose, {
            chosen: options[active]?.id,
            clear: () => setQuery(''),
          })
        }
      />
      <div className="ctz-popup" hidden={!open || (!file && !loading)}>
        <div
          className="ctz-list"
          id={listId}
          role="listbox"
          aria-label={search.listLabel}
          hidden={!listed}
        >
          {options.map((place, position) => (
            <div
              key={place.id}
              id={optionId(position)}
              role="option"
              tabIndex={-1}
              aria-selected={position === active}
              className="ctz-option"
              onMouseDown={(event) => event.preventDefault()}
              onClick={() => choose(place.id)}
            >
              <span>{placeLabel(place)}</span>
              <span className="ctz-option-offset">{formatClock(place.zone, now, false)}</span>
            </div>
          ))}
        </div>
        <p className="ctz-count" data-testid="ctz-count" aria-hidden="true">
          {file ? countText : search.loading}
        </p>
      </div>
      <p className="sr-only" role="status" data-testid="ctz-count-live">
        {announced}
      </p>
    </div>
  );
}
