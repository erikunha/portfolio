import { type CardWords, footOf } from './card';
import { cardDay } from './card-day';
import type { Building, City } from './layout';
import type { Play } from './loop';
import { visit } from './pick';

const NONE = -1;

export type RangeSetup = {
  range: HTMLInputElement;
  city: City;
  locale: string;
  until: string;
  play: Play;
  chosen: (building: Building) => void;
  changed: () => void;
  signal: AbortSignal;
  words: CardWords;
};

export function bindRange(setup: RangeSetup): void {
  const { range, city, play, chosen, changed, signal, locale, until, words } = setup;
  const newestAt = city.all.length - 1;
  const name = (building: Building | undefined) => {
    if (!building) return;
    const { number, day, open } = building.pull;
    const when = cardDay(locale, open ? until : day, until);
    const spoken = `#${number} ${when}, ${footOf(building, words, locale)}`;
    range.setAttribute('aria-valuetext', spoken);
  };
  const choose = () => {
    play.step = newestAt - Number(range.value);
    const building = city.all[play.step];
    name(building);
    if (building) chosen(building);
    changed();
  };
  const leave = () => {
    play.step = NONE;
    changed();
  };
  const open = (event: KeyboardEvent) => {
    if (event.key !== 'Enter') return;
    choose();
    visit(city.all[play.step]);
  };
  const last = String(newestAt);
  const value = range.max === last ? range.value : last;
  range.max = last;
  range.value = value;
  name(city.all[newestAt - Number(value)]);
  range.addEventListener('input', choose, { signal });
  range.addEventListener('focus', choose, { signal });
  range.addEventListener('blur', leave, { signal });
  range.addEventListener('keydown', open, { signal });
  if (document.activeElement === range) choose();
}
