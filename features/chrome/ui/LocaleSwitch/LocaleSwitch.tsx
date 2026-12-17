import type { ComponentPropsWithoutRef } from 'react';
import type { SiteLocale } from '@/content/site-locale';
import { Button, type ButtonSize } from '@/design-system';
import { joinClassNames } from '@/lib/class-names/join-class-names';

type LocaleSwitchProps = Omit<ComponentPropsWithoutRef<'nav'>, 'children' | 'aria-label'> & {
  label: string;
  current: SiteLocale;
  hrefs: Record<SiteLocale, string>;
  names: Record<SiteLocale, string>;
  size?: ButtonSize;
  buttonClassName?: string | undefined;
};

const LINK_CLASSES =
  'aria-[current=page]:border-(color:--color-accent) aria-[current=page]:underline aria-[current=page]:underline-offset-4 aria-[current=page]:decoration-2';

export function LocaleSwitch({
  label,
  current,
  hrefs,
  names,
  size = 'sm',
  buttonClassName,
  className,
  ...navProps
}: LocaleSwitchProps) {
  return (
    <nav {...navProps} aria-label={label} className={joinClassNames('flex gap-2', className)}>
      {(Object.keys(hrefs) as SiteLocale[]).map((candidate) => {
        const active = candidate === current;
        return (
          <Button
            key={candidate}
            as="a"
            href={hrefs[candidate]}
            hrefLang={candidate}
            size={size}
            variant="secondary"
            className={joinClassNames(LINK_CLASSES, buttonClassName)}
            {...(active ? { 'aria-current': 'page' as const } : {})}
          >
            {candidate.toUpperCase()}
            <span lang={candidate} className="sr-only">
              &nbsp;{names[candidate]}
            </span>
          </Button>
        );
      })}
    </nav>
  );
}
