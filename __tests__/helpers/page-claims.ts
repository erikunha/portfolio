import { readFlight } from '@/scripts/gates/flight-payload';
import { type Claim, isClientClaim, states, withheldReason } from '@/scripts/lib/pull-title-rules';

const FLIGHT_SCRIPT = /<script>self\.__next_f\.push\(.*?<\/script>/gs;
const MARKUP_CHARACTERS: Readonly<Record<string, string>> = {
  '&': '&amp;',
  '<': '&lt;',
  '>': '&gt;',
  '"': '&quot;',
  "'": '&#x27;',
};

const asMarkup = (title: string): string =>
  `>${title.replace(/[&<>"']/g, (character) => MARKUP_CHARACTERS[character] ?? character)}<`;

const withoutTitles = (page: string, titles: readonly string[]): string =>
  titles.reduce(
    (text, title) => text.replaceAll(asMarkup(title), '><').replaceAll(JSON.stringify(title), '""'),
    page,
  );

export function claimFailures(
  page: string,
  titles: readonly string[],
  claims: readonly (Claim & { reason: string })[],
): string[] {
  const whole = `${page.replace(FLIGHT_SCRIPT, '')}\n${readFlight(page).decoded}`;
  const copy = withoutTitles(whole, titles);
  const claimed = claims
    .filter((claim) => states(claim, isClientClaim(claim) ? whole : copy))
    .map(({ name, reason }) => `${name}. ${reason}`);
  const published = titles.flatMap((title) => {
    const reason = withheldReason(title);
    return reason ? [`pull request title "${title}": ${reason}`] : [];
  });
  return [...claimed, ...published];
}
