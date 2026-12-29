import { describe, expect, it } from 'vitest';
import { claimFailures } from './page-claims';

const finds = (words: RegExp) => (text: string) => (words.test(text) ? [text] : []);

const wording = {
  name: 'made-up wording',
  hits: finds(/zorblax sponsorship/i),
  reason: 'not copy',
};
const client = {
  name: 'made-up client name',
  hits: finds(/quux industries/i),
  reason: 'never named',
};

const flight = (row: string) =>
  `<script>self.__next_f.push([1,${JSON.stringify(row).replaceAll('&', '\\u0026')}])</script>`;
const rendered = (title: string, html: string) => {
  const row = `1:["$","span",null,{"children":${JSON.stringify(title)}}]`;
  const middle = Math.floor(row.length / 2);
  return `<li><span>${html}</span></li>${flight(row.slice(0, middle))}${flight(row.slice(middle))}`;
};

const title = 'Offer Zorblax sponsorship & "more"';
const page = rendered(title, 'Offer Zorblax sponsorship &amp; &quot;more&quot;');

describe('the claims of a rendered page', () => {
  it('does not read a pull request title as site copy, in the markup or in the flight', () => {
    expect(claimFailures(page, [title], [wording])).toEqual([]);
  });

  it('still reads the same words anywhere else on the page', () => {
    const copy = `${page}<p>We offer Zorblax sponsorship.</p>`;
    expect(claimFailures(copy, [title], [wording])).toEqual(['made-up wording. not copy']);
    expect(claimFailures(page, [], [wording])).toEqual(['made-up wording. not copy']);
  });

  it('reads the client name in the whole page, a title included', () => {
    const named = 'Ship the Quux Industries dashboard';
    expect(claimFailures(rendered(named, named), [named], [client])).toEqual([
      'made-up client name. never named',
    ]);
  });

  it('reads each title with the rules the generator publishes by', () => {
    expect(claimFailures('', ['Port the harness to the other editor'], [])).toEqual([
      'pull request title "Port the harness to the other editor": private tooling',
    ]);
  });
});
