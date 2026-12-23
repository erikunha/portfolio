import type { ComponentPropsWithoutRef, ReactNode } from 'react';
import { joinClassNames } from '@/lib/class-names/join-class-names';

export type CmdLineProps = Omit<ComponentPropsWithoutRef<'div'>, 'children'> & {
  user: string;
  command: string;
  output?: ReactNode;
  prompt?: string;
};

export function CmdLine({
  user,
  command,
  output,
  prompt = ':~$',
  className,
  ...rest
}: CmdLineProps) {
  return (
    <div
      className={joinClassNames('cmd-line font-mono text-sm leading-ratio-1-55', className)}
      {...rest}
    >
      <div className="flex flex-wrap gap-x-1">
        <span className="text-signal-400">{user}</span>
        <span className="text-signal-400">{prompt}</span>
        <span className="text-(color:--color-text)">{command}</span>
      </div>
      {output != null && <div className="text-(color:--color-text) mt-1">{output}</div>}
    </div>
  );
}
