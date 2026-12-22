import type { ComponentPropsWithoutRef, ReactNode } from 'react';
import { joinClassNames } from '@/lib/class-names/join-class-names';

export type BadgeVariant = 'default' | 'dot';
export type BadgeSize = 'sm' | 'md';
export type BadgeProps = Omit<ComponentPropsWithoutRef<'span'>, 'children'> & {
  variant?: BadgeVariant;
  size?: BadgeSize;
  children: ReactNode;
};

export function Badge({
  variant = 'default',
  size = 'md',
  className,
  children,
  ...rest
}: BadgeProps) {
  return (
    <span {...rest} className={joinClassNames('badge', size === 'sm' && 'badge-sm', className)}>
      {variant === 'dot' && <span className="badge-dot" aria-hidden="true" />}
      {children}
    </span>
  );
}
