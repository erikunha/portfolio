import { type KeyboardEvent, useId, useMemo, useState } from 'react';
import type { ContactContent } from '@/content/contact';
import { fillCopy } from '@/content/contact-phrases';
import {
  filterZones,
  formatUtcOffset,
  supportedZones,
  zoneLabel,
  zoneOffsetMinutes,
} from '@/lib/timezone/zones';

const RESULT_LIMIT = 8;
const NO_ACTIVE_OPTION = -1;
const FIRST_OPTION = 0;
const STEP = 1;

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

export function ZoneCombobox({
  copy,
  now,
  onSelect,
}: {
  copy: ContactContent['timezone'];
  now: Date;
  onSelect: (zone: string) => void;
}) {
  const { search } = copy;
  const id = useId();
  const inputId = `${id}-input`;
  const listId = `${id}-list`;
  const optionId = (index: number) => `${id}-option-${index}`;
  const zones = useMemo(() => supportedZones(), []);
  const [query, setQuery] = useState('');

  const result = useMemo(
    () => filterZones(zones, query, RESULT_LIMIT, copy.places),
    [zones, query, copy.places],
  );
  const offsets = useMemo(
    () => result.zones.map((zone) => formatUtcOffset(zoneOffsetMinutes(zone, now))),
    [result.zones, now],
  );
  const listbox = useListbox(result.zones.length);
  const { open, active } = listbox;

  function choose(zone: string) {
    setQuery('');
    listbox.close();
    onSelect(zone);
  }

  const countText = fillCopy(search.count, { matches: result.total, total: zones.length });
  const activeId =
    open && active >= FIRST_OPTION && result.zones[active] ? optionId(active) : undefined;

  return (
    <div className="ctz-combobox">
      <label className="ctz-search-label" htmlFor={inputId}>
        {search.label}
      </label>
      <input
        id={inputId}
        className="ctz-input"
        type="text"
        role="combobox"
        aria-expanded={open}
        aria-controls={listId}
        aria-autocomplete="list"
        aria-activedescendant={activeId}
        autoComplete="off"
        spellCheck={false}
        placeholder={search.placeholder}
        value={query}
        onChange={(event) => {
          setQuery(event.target.value);
          listbox.setOpen(true);
          listbox.setActive(FIRST_OPTION);
        }}
        onClick={() => listbox.setOpen(true)}
        onBlur={listbox.close}
        onKeyDown={(event) =>
          handleComboKey(event, listbox, choose, {
            chosen: result.zones[active],
            clear: () => setQuery(''),
          })
        }
      />
      <div className="ctz-popup" hidden={!open}>
        <div
          className="ctz-list"
          id={listId}
          role="listbox"
          aria-label={search.listLabel}
          hidden={!open}
        >
          {result.zones.map((zone, index) => (
            <div
              key={zone}
              id={optionId(index)}
              role="option"
              tabIndex={-1}
              aria-selected={index === active}
              className="ctz-option"
              onMouseDown={(event) => event.preventDefault()}
              onClick={() => choose(zone)}
            >
              <span>{zoneLabel(zone, copy.places)}</span>
              <span className="ctz-option-offset">{offsets[index]}</span>
            </div>
          ))}
        </div>
        <p className="ctz-count" data-testid="ctz-count" aria-hidden="true">
          {countText}
        </p>
      </div>
      <p className="sr-only" role="status" data-testid="ctz-count-live">
        {open ? countText : ''}
      </p>
    </div>
  );
}
