import type { ComponentPropsWithoutRef, ReactNode } from 'react';
import { joinClassNames } from '@/lib/class-names/join-class-names';

export type KbdKeyProps = Omit<ComponentPropsWithoutRef<'kbd'>, 'children'> & {
  size?: 'sm' | 'md';
  children: ReactNode;
};

export function KbdKey({ size = 'md', className, children, ...rest }: KbdKeyProps) {
  return (
    <kbd {...rest} className={joinClassNames('kbd-key', size === 'sm' && 'kbd-key-sm', className)}>
      {children}
    </kbd>
  );
}
