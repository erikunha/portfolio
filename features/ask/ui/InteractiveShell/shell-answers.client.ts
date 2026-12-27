'use client';

import { shellAnswersPath } from '@/content/shell-ui';
import type { ShellResponse } from '@/content/shell-ui.schema';
import type { SiteLocale } from '@/content/site-locale';

const requests = new Map<SiteLocale, Promise<readonly ShellResponse[]>>();

async function requestAnswers(locale: SiteLocale): Promise<readonly ShellResponse[]> {
  const response = await fetch(shellAnswersPath(locale));
  if (!response.ok) throw new Error(`shell answers: ${response.status}`);
  return response.json();
}

export function loadShellAnswers(locale: SiteLocale): Promise<readonly ShellResponse[]> {
  let pending = requests.get(locale);
  if (!pending) {
    pending = requestAnswers(locale);
    pending.catch(() => requests.delete(locale));
    requests.set(locale, pending);
  }
  return pending;
}

export function prefetchShellAnswers(locale: SiteLocale): void {
  loadShellAnswers(locale).catch(() => undefined);
}
