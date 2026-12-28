import { Fragment, type ReactElement } from 'react';
import { type DawMixerCopy, PLUGIN_STRENGTH_STEPS } from '@/content/daw-mixer';
import type { DawMixer } from '@/content/daw-mixer.schema';
import { cn } from '@/lib/class-names/cn';

const AFTER_UNDERSCORE = /(?<=_)/;

export function ParsedText({ text }: { text: string }) {
  const parts = text.split(/\*\*(.+?)\*\*/g);
  return (
    <>
      {parts.map((part, i) =>
        // biome-ignore lint/suspicious/noArrayIndexKey: the parts alternate plain and bold in one fixed string that never reorders, and an empty or repeated part makes its text a poor key
        i % 2 === 1 ? <strong key={i}>{part}</strong> : part,
      )}
    </>
  );
}

const strengthDots = new Map<string, ReactElement[]>();

function buildStrengthDots(strength: number, dotClassName: string): ReactElement[] {
  return Array.from({ length: PLUGIN_STRENGTH_STEPS }, (_, i) => {
    const cls = cn(
      'block bg-(color:--color-accent)',
      i < strength ? 'meter-fill' : 'meter-dim opacity-[0.22]',
      dotClassName,
    );
    return (
      // biome-ignore lint/suspicious/noArrayIndexKey: a fixed-length row of identical spans that never reorders, so the index is their only identity
      <span key={i} className={cls} />
    );
  });
}

export function StrengthDots({
  strength,
  dotClassName,
}: {
  strength: number;
  dotClassName: string;
}) {
  const shape = `${strength} ${dotClassName}`;
  const shared = strengthDots.get(shape) ?? buildStrengthDots(strength, dotClassName);
  strengthDots.set(shape, shared);
  return shared;
}

export function FaderBar({ pct, bright = false }: { pct: number; bright?: boolean }) {
  return (
    <div
      className="h-pip bg-(color:--color-signal-quiet) border border-(color:--color-signal-quiet) relative overflow-hidden"
      aria-hidden="true"
    >
      <div
        className={cn(
          'meter-fill absolute left-0 top-0 bottom-0 bg-(color:--color-accent) opacity-85',
          bright && 'opacity-100',
        )}
        style={{ width: `${pct}%` }}
      />
    </div>
  );
}

export function SessionSummary({ mixer, copy }: { mixer: DawMixer; copy: DawMixerCopy }) {
  return (
    <>
      <strong className="text-(color:--color-accent)">
        {mixer.sessionName.split(AFTER_UNDERSCORE).map((part) => (
          <Fragment key={part}>
            {part}
            <wbr />
          </Fragment>
        ))}
      </strong>{' '}
      {copy.separator} <span className="text-(color:--color-accent)">{mixer.status}</span>
    </>
  );
}
