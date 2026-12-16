import type { ComponentPropsWithoutRef, ReactNode } from 'react';
import { cn } from '@/lib/class-names/cn';

export type KbdKeyProps = Omit<ComponentPropsWithoutRef<'kbd'>, 'children'> & {
  size?: 'sm' | 'md';
  children: ReactNode;
};

export function KbdKey({ size = 'md', className, children, ...rest }: KbdKeyProps) {
  return (
    <kbd
      {...rest}
      className={cn(
        'kbd-key inline-flex items-center border border-(color:--color-border) text-(color:--color-text) font-mono rounded-control',
        size === 'sm' && 'text-xs px-1 py-0',
        size === 'md' && 'text-xs px-pip py-px',
        className,
      )}
    >
      {children}
    </kbd>
  );
}
