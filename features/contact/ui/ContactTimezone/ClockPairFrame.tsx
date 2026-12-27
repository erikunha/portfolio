import type { ContactContent } from '@/content/contact';

export function ClockPairFrame({
  copy,
  erik,
  you,
  live = false,
}: {
  copy: ContactContent['timezone']['clocks'];
  erik: string;
  you: string;
  live?: boolean;
}) {
  return (
    <p className="ctz-clocks">
      <span className="ctz-clock">
        <span className="ctz-clock-caption">{copy.erik}</span>{' '}
        <span
          className="ctz-clock-time"
          data-tone="erik"
          data-testid={live ? 'ctz-clock-erik' : undefined}
        >
          {erik}
        </span>
      </span>
      <span className="ctz-clock-link" aria-hidden="true">
        {copy.link}
      </span>
      <span className="ctz-clock">
        <span className="ctz-clock-caption">{copy.you}</span>{' '}
        <span className="ctz-clock-time" data-testid={live ? 'ctz-clock-you' : undefined}>
          {you}
        </span>
      </span>
    </p>
  );
}
