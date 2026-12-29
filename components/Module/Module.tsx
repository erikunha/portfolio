import { type CSSProperties, Fragment, type ReactNode } from 'react';
import { deferProps } from '@/lib/dom/defer-props';
import { type ModuleVariant, moduleHeaderId } from './module.constants';

const TYPE_CHARS_PROPERTY = '--module-type-chars';

const COMMAND_LANG = 'en';

const AFTER_PATH_SEPARATOR = /(?<=\/)/;

function breakablePath(command: string): ReactNode {
  return command.split(AFTER_PATH_SEPARATOR).map((part, position) => (
    // biome-ignore lint/suspicious/noArrayIndexKey: the parts come from one fixed string and never reorder
    <Fragment key={position}>
      {position > 0 ? <wbr /> : null}
      {part}
    </Fragment>
  ));
}

function scrollTypeStyle(text: string): CSSProperties {
  return { [TYPE_CHARS_PROPERTY]: text.length } as CSSProperties;
}

export type ModuleProps = {
  id: string;
  header: string;
  mobileHeader?: string;
  name?: string;
  icon?: ReactNode;
  defer?: boolean | undefined;
  variant?: ModuleVariant;
  children: ReactNode;
};

export function Module({
  id,
  header,
  mobileHeader,
  name,
  icon,
  defer = false,
  variant,
  children,
}: ModuleProps) {
  const commandDecorative = Boolean(name) || undefined;
  const seeThrough = variant === 'see-through';
  return (
    <section
      id={id}
      tabIndex={-1}
      aria-labelledby={moduleHeaderId(id)}
      {...deferProps(
        defer,
        `mb-(--space-section) ${seeThrough ? '' : 'border border-(color:--color-border-strong) bg-(color:--color-surface) md:bg-transparent md:border-0 overflow-hidden md:overflow-visible'}`,
      )}
    >
      <header
        className={[
          'flex items-center gap-2 w-full',
          'px-4 py-3 min-h-11 border-b border-signal-quiet',
          seeThrough ? '' : 'bg-signal-glow-04',
          'md:px-0 md:py-0 md:min-h-0 md:bg-transparent md:border-b-0 md:mb-2',
        ].join(' ')}
      >
        <h2
          id={moduleHeaderId(id)}
          className="module-heading flex-1 flex items-center gap-2 text-(color:--color-accent) font-mono text-base md:text-lg font-bold tracking-md md:tracking-xl uppercase m-0"
        >
          {name ? <span className="module-name">{name}</span> : null}
          {icon ? (
            <span
              className="inline-flex w-5 h-5 items-center justify-center text-(color:--color-accent) [&_svg]:w-icon [&_svg]:h-icon [&_svg]:stroke-current [&_svg]:fill-none [&_svg]:[stroke-width:1.4]"
              aria-hidden
            >
              {icon}
            </span>
          ) : null}
          <span
            className="module-scroll-type hidden md:inline"
            style={scrollTypeStyle(header)}
            lang={COMMAND_LANG}
            translate="no"
            aria-hidden={commandDecorative}
          >
            <span className="module-scroll-type-text">{breakablePath(header)}</span>
          </span>
          <span
            className="module-scroll-type md:hidden"
            style={scrollTypeStyle(mobileHeader ?? header)}
            lang={COMMAND_LANG}
            translate="no"
            aria-hidden={commandDecorative}
          >
            <span className="module-scroll-type-text">{breakablePath(mobileHeader ?? header)}</span>
          </span>
        </h2>
      </header>
      <div className="module-body-content" data-variant={variant}>
        {children}
      </div>
    </section>
  );
}
