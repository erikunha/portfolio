import type { HTMLAttributes } from 'react';
import { cn } from '@/lib/class-names/cn';

export type StatTileProps = HTMLAttributes<HTMLDListElement> & {
  value: string;
  label: string;
  variant?: 'default' | 'compact' | 'display';
};

const variantClasses: Record<NonNullable<StatTileProps['variant']>, string> = {
  compact: 'text-xs',
  default: 'text-base max-md:text-xs',
  display: 'text-2xl max-md:text-base',
};

export function StatTile({ value, label, variant = 'default', className, ...rest }: StatTileProps) {
  return (
    <dl
      {...rest}
      className={cn(
        'stat-tile flex flex-col py-chip px-[var(--stat-tile-pad-x,10px)] m-0',
        className,
      )}
    >
      <dt className="stat-tile-label text-(color:--color-text-secondary) text-[length:var(--stat-tile-label-size,var(--text-xs))] tracking-[var(--stat-tile-tracking,0.08em)] font-mono leading-ratio-1-3">
        {label}
      </dt>
      <dd
        className={cn(
          'stat-tile-value order-first text-(color:--color-accent) font-bold tracking-xs font-mono leading-ratio-1 m-0',
          variantClasses[variant],
        )}
      >
        {value}
      </dd>
    </dl>
  );
}
