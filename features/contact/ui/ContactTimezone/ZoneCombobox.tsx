import {
  type FocusEvent,
  type KeyboardEvent,
  type RefObject,
  useEffect,
  useId,
  useMemo,
  useRef,
  useState,
} from 'react';
import type { TimezonePanelCopy } from '@/content/contact';
import { fillCopy } from '@/content/contact-phrases';
import { foldSearchText } from '@/content/zone-text';
import { cityIndex, searchCities } from '@/lib/timezone/city-search';
import {
  cityPlace,
  type Place,
  type PlaceFile,
  placeLabel,
  zonePlaceName,
} from '@/lib/timezone/place-lookup';
import { formatUtcOffset, zoneOffsetMinutes } from '@/lib/timezone/zones';
import type { useCities } from './useCities.client';
import { gapMinutes, longGap, shortGap, ZonePreview } from './ZonePreview';

const RESULT_LIMIT = 30;
const SUGGESTION_LIMIT = 6;
const SUGGESTED_ZONES = [
  'Europe/Lisbon',
  'America/New_York',
  'Asia/Dubai',
  'Asia/Tokyo',
  'America/Los_Angeles',
  'Australia/Sydney',
  'Asia/Kolkata',
];
const FIRST_OPTION = 0;
const STEP = 1;
const LOADING_LINE_DELAY_MS = 300;
const COUNT_ANNOUNCE_IDLE_MS = 1400;

const KEY_DOWN = 'ArrowDown';
const KEY_UP = 'ArrowUp';
const KEY_ENTER = 'Enter';
const KEY_ESCAPE = 'Escape';
const PRESS = 'mousedown';
const RELEASES = ['mouseup', 'dragend', 'contextmenu', 'pointercancel'];

type Moved = false | 'key' | 'point';

function useListbox(count: number) {
  const [open, setOpen] = useState(false);
  const [active, setActive] = useState(FIRST_OPTION);
  const [moved, setMoved] = useState<Moved>(false);
  const last = Math.max(FIRST_OPTION, count - STEP);
  const current = Math.min(active, last);

  function close() {
    setOpen(false);
    setActive(FIRST_OPTION);
    setMoved(false);
  }

  function show(position = FIRST_OPTION, how: Moved = false) {
    setOpen(true);
    setActive(position);
    setMoved(how);
  }

  function move(delta: number) {
    if (!open) return show();
    if (!moved) return show(current, 'key');
    show(Math.min(last, Math.max(FIRST_OPTION, current + delta)), 'key');
  }

  return { open, active: current, moved, close, show, move };
}

type Listbox = ReturnType<typeof useListbox>;

function useLeave(open: boolean, leave: () => void) {
  const pressed = useRef(false);
  useEffect(() => {
    if (!open) return;
    const listening = new AbortController();
    const options = { capture: true, signal: listening.signal };
    const track = ({ type }: Event) => {
      pressed.current = type === PRESS;
    };
    for (const type of [PRESS, ...RELEASES]) document.addEventListener(type, track, options);
    return () => {
      pressed.current = false;
      listening.abort();
    };
  }, [open]);
  return ({ currentTarget: field }: FocusEvent<HTMLInputElement>) => {
    if (document.activeElement === field) return;
    if (!pressed.current) return leave();
    const released = new AbortController();
    const afterClick = () => {
      if (document.activeElement !== field) leave();
    };
    const release = () => {
      released.abort();
      setTimeout(afterClick);
    };
    for (const type of RELEASES) {
      document.addEventListener(type, release, { signal: released.signal });
    }
  };
}

function handleComboKey(
  event: KeyboardEvent<HTMLInputElement>,
  listbox: Listbox,
  choose: (zone: string) => void,
  { chosen, typed, leave }: { chosen: string | null; typed: string; leave: () => void },
) {
  if (event.nativeEvent.isComposing) return;
  if (event.key === KEY_DOWN || event.key === KEY_UP) {
    event.preventDefault();
    return listbox.move(event.key === KEY_DOWN ? STEP : -STEP);
  }
  if (event.key === KEY_ENTER && listbox.open) {
    event.preventDefault();
    if (chosen) return choose(chosen);
    if (!typed) listbox.close();
  }
  if (event.key !== KEY_ESCAPE) return;
  if (listbox.open) event.preventDefault();
  leave();
}

function suggestions(file: PlaceFile, home: string, at: Date) {
  const hours = new Set([zoneOffsetMinutes(home, at)]);
  return SUGGESTED_ZONES.map((zone) => zonePlaceName(file, zone))
    .filter((place): place is Place => {
      if (!place) return false;
      const offset = zoneOffsetMinutes(place.zone, at);
      if (hours.has(offset)) return false;
      hours.add(offset);
      return true;
    })
    .slice(0, SUGGESTION_LIMIT);
}

function Highlight({ name, folded, length }: { name: string; folded: string; length: number }) {
  const start = name.slice(0, length);
  if (!length || foldSearchText(start) !== folded) return name;
  return (
    <>
      <mark>{start}</mark>
      {name.slice(length)}
    </>
  );
}

function keepFieldFocus(node: HTMLDivElement) {
  const hold = (event: Event) => event.preventDefault();
  node.addEventListener('mousedown', hold);
  return () => node.removeEventListener('mousedown', hold);
}

function Popup({
  copy,
  listId,
  optionId,
  options,
  query,
  listbox,
  now,
  note,
  hidden,
  onChoose,
}: {
  copy: TimezonePanelCopy;
  listId: string;
  optionId: (position: number) => string;
  options: Place[];
  query: string;
  listbox: Listbox;
  now: Date;
  note: string | null;
  hidden: boolean;
  onChoose: (id: string) => void;
}) {
  const { search } = copy;
  const listed = options.length > 0;
  const folded = foldSearchText(query);
  const current = listbox.open && listed ? options[listbox.active] : undefined;
  return (
    <div className="ctz-popup" ref={keepFieldFocus} hidden={hidden}>
      <div className="ctz-results">
        <p className="ctz-rule" aria-hidden="true">
          {query ? search.results : search.suggestions}
        </p>
        <div
          className="ctz-list"
          id={listId}
          role="listbox"
          tabIndex={-1}
          aria-label={search.listLabel}
          hidden={!listbox.open || !listed}
        >
          {(listbox.open ? options : []).map((place, position) => (
            <div
              key={place.id}
              id={optionId(position)}
              role="option"
              tabIndex={-1}
              aria-selected={listbox.moved !== false && position === listbox.active}
              data-active={position === listbox.active || undefined}
              className="ctz-option"
              onMouseMove={() => {
                if (position !== listbox.active || listbox.moved === false) {
                  listbox.show(position, 'point');
                }
              }}
              onClick={() => onChoose(place.id)}
            >
              <span className="ctz-option-name">
                <span className="ctz-option-city">
                  <Highlight name={place.city} folded={folded} length={query.length} />
                </span>{' '}
                <span className="ctz-option-country">
                  {place.country === place.city ? null : place.country}
                </span>
              </span>
              <span className="ctz-option-offset">{shortGap(gapMinutes(place.zone, now))}</span>
            </div>
          ))}
        </div>
        {note ? <p className="ctz-note">{note}</p> : null}
      </div>
      {current ? (
        <div className="ctz-side">
          <p className="ctz-rule" aria-hidden="true">
            {copy.preview.title}
          </p>
          <ZonePreview copy={copy} place={current} now={now} onUse={() => onChoose(current.id)} />
        </div>
      ) : null}
    </div>
  );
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

function reachable(file: PlaceFile | null, ids: string[] | null, home: string, at: Date) {
  if (!file) return [];
  if (!ids) return suggestions(file, home, at);
  return ids.map((id) => cityPlace(file, id)).filter((place) => place !== null);
}

function useCountAnnouncement(
  copy: TimezonePanelCopy,
  {
    open,
    failed,
    key,
    countText,
  }: { open: boolean; failed: boolean; key: string; countText: string },
) {
  const waiting = open && countText === '' && !failed;
  const loading = useAfter(LOADING_LINE_DELAY_MS, waiting, 'loading');
  const settled = useAfter(COUNT_ANNOUNCE_IDLE_MS, open && countText !== '', key);
  const resting = settled ? countText : '';
  const settledText = failed ? copy.location.failed : resting;
  return { loading, announced: loading ? copy.search.loading : settledText };
}

function FieldEnd({
  copy,
  count,
  open,
  back,
  onBack,
}: {
  copy: TimezonePanelCopy;
  count: string;
  open: boolean;
  back: string | null;
  onBack: () => void;
}) {
  const { search } = copy;
  if (back && !open) {
    return (
      <button
        type="button"
        className="ctz-back"
        aria-label={`${search.back}, ${back}`}
        onClick={onBack}
      >
        <span aria-hidden="true">←</span> {back}
      </button>
    );
  }
  return (
    <span className="ctz-count" data-testid="ctz-count" aria-hidden="true">
      {count}
      {count && !open ? <span className="ctz-count-unit"> {search.unit}</span> : null}
    </span>
  );
}

function countsOf(
  { search, placeLocale }: TimezonePanelCopy,
  cities: number | undefined,
  { typed, active, reach }: { typed: string; active: number; reach: number },
) {
  if (!cities) return { count: '', countText: '' };
  if (!typed) {
    const total = new Intl.NumberFormat(placeLocale).format(cities);
    return { count: total, countText: fillCopy(search.countAll, { total }) };
  }
  if (!reach) return { count: '0', countText: search.empty };
  return {
    count: fillCopy(search.position, { at: String(active + STEP), total: String(reach) }),
    countText: fillCopy(search.count, { matches: String(reach) }),
  };
}

function popupNote({ search }: TimezonePanelCopy, file: PlaceFile | null, reach: number) {
  if (!file) return search.loading;
  return reach === 0 ? search.empty : null;
}

function previewText(copy: TimezonePanelCopy, place: Place | undefined, now: Date) {
  if (!place) return '';
  const lead = fillCopy(copy.preview.lead, { place: placeLabel(place) });
  return `${lead}, ${longGap(copy, gapMinutes(place.zone, now))}`;
}

export function ZoneCombobox({
  copy,
  cities,
  home,
  picked,
  inputRef,
  now,
  onSelect,
  onPreview,
  onReset,
}: {
  copy: TimezonePanelCopy;
  cities: ReturnType<typeof useCities>;
  home: string;
  picked: boolean;
  inputRef: RefObject<HTMLInputElement | null>;
  now: Date;
  onSelect: (id: string) => void;
  onPreview: (id: string | null) => void;
  onReset: () => void;
}) {
  const { search } = copy;
  const { file, failed, load } = cities;
  const id = useId();
  const inputId = `${id}-input`;
  const listId = `${id}-list`;
  const optionId = (position: number) => `${id}-option-${position}`;
  const [query, setQuery] = useState('');
  const typed = query.trim();

  const index = useMemo(() => (file ? cityIndex(file) : null), [file]);
  const found = useMemo(
    () => (index && typed ? searchCities(index, typed, RESULT_LIMIT) : null),
    [index, typed],
  );
  const options = reachable(file, found, home, now);
  const listbox = useListbox(options.length);
  const { open, active, moved } = listbox;
  const listed = open && options.length > 0;
  const current = listed ? options[active] : undefined;
  const previewed = moved ? current : undefined;
  const previewId = previewed?.id ?? null;

  useEffect(() => onPreview(previewId), [previewId, onPreview]);

  function choose(cityId: string) {
    setQuery('');
    listbox.close();
    onSelect(cityId);
  }

  function leave() {
    if (file) setQuery('');
    listbox.close();
  }

  const onLeave = useLeave(open, leave);

  function reveal() {
    if (!file) load();
    if (!open) listbox.show();
  }

  const reach = options.length;
  const { count, countText } = countsOf(copy, index?.length, { typed, active, reach });
  const { loading, announced } = useCountAnnouncement(copy, {
    open,
    failed: failed && !file,
    key: `${query} ${countText}`,
    countText,
  });
  const activeId = previewed ? optionId(active) : undefined;
  const settled = useAfter(COUNT_ANNOUNCE_IDLE_MS, previewId !== null, previewId ?? '');

  useEffect(() => {
    if (activeId && moved === 'key') {
      document.getElementById(activeId)?.scrollIntoView({ block: 'nearest' });
    }
  }, [activeId, moved]);

  return (
    <div className="ctz-combobox" data-open={open || undefined}>
      <label className="ctz-search-label" htmlFor={inputId}>
        {search.label}
      </label>
      <div className="ctz-prompt" data-back={(picked && !open) || undefined}>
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
          enterKeyHint="done"
          placeholder={search.placeholder}
          value={query}
          onFocus={() => {
            if (!file) load();
          }}
          onChange={(event) => {
            setQuery(event.target.value);
            listbox.show(FIRST_OPTION, event.target.value.trim() ? 'key' : false);
          }}
          onClick={reveal}
          onBlur={onLeave}
          onKeyDown={(event) =>
            handleComboKey(event, listbox, choose, { chosen: previewId, typed, leave })
          }
        />
        <FieldEnd
          copy={copy}
          count={count}
          open={open}
          back={picked ? formatUtcOffset(zoneOffsetMinutes(home, now)) : null}
          onBack={onReset}
        />
      </div>
      <Popup
        copy={copy}
        listId={listId}
        optionId={optionId}
        options={options}
        query={typed}
        listbox={listbox}
        now={now}
        note={popupNote(copy, file, reach)}
        hidden={!open || (!file && !loading)}
        onChoose={choose}
      />
      <p className="sr-only" role="status" data-testid="ctz-count-live">
        {announced}
      </p>
      <p className="sr-only" role="status" data-testid="ctz-preview-live">
        {previewText(copy, settled ? previewed : undefined, now)}
      </p>
    </div>
  );
}
