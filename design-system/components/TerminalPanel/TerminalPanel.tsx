import type { ComponentPropsWithoutRef, ReactNode } from 'react';
import { cn } from '@/lib/class-names/cn';

export type BorderStyle = 'solid' | 'dashed';
export type AsElement = 'div' | 'section' | 'article';

export type TerminalPanelProps = ComponentPropsWithoutRef<'div'> & {
  borderStyle?: BorderStyle;
  as?: AsElement;
  header?: ReactNode;
};

export function TerminalPanel({
  borderStyle = 'solid',
  as = 'div',
  header,
  children,
  className,
  ...rest
}: TerminalPanelProps) {
  const Element = as;
  return (
    <Element
      className={cn(
        'terminal-panel border border-(color:--color-border-strong) bg-(color:--color-surface)',
        borderStyle === 'dashed' && 'border-dashed',
        className,
      )}
      {...rest}
    >
      {header != null && (
        <div className="border-b border-(color:--color-border-strong) py-pip px-panel @md:px-panel-wide @4xl:px-6 text-xs tracking-2xl text-(color:--color-accent) font-mono">
          {header}
        </div>
      )}
      {children}
    </Element>
  );
}
