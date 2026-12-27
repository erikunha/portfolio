'use client';

import type { ReactNode } from 'react';
import { LanguageSwitch, MenuTrigger } from '@/features/chrome/ui/SectionNavigation';

export function MobileTitleBar({ brand }: { brand: ReactNode }) {
  return (
    <header className="mobile-title-bar sticky z-(--z-title-bar) flex flex-wrap items-center gap-2.5 px-(--space-gutter) py-2.5 bg-(color:--color-surface) border-b border-(color:--color-border-strong)">
      <div className="flex-1">
        <MenuTrigger />
      </div>
      <div>
        <LanguageSwitch />
      </div>
      <div className="flex flex-1 justify-end">{brand}</div>
    </header>
  );
}
