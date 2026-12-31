import { getByRole, render, screen, within } from '@testing-library/react';
import { renderToStaticMarkup } from 'react-dom/server';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { aboutContent } from '@/content/about';
import { profile } from '@/content/profile';
import { SCROLL_REGION_LABELS } from '@/content/section-labels';
import { SITE_LOCALE } from '@/content/site-locale';
import { About } from './About';

const INDENT_UNIT = 2;

afterEach(() => {
  vi.unstubAllGlobals();
});

describe('About r106 composition', () => {
  it('renders five framed panels with titles in their top bands', () => {
    const { container } = render(<About locale={SITE_LOCALE.en} />);
    const panels = container.querySelectorAll('.panel');
    expect(panels).toHaveLength(5);
    expect(
      [...panels].map((panel) => {
        const heading = within(panel as HTMLElement).getByRole('heading', { level: 3 });
        expect(heading.parentElement).toBe(panel.querySelector(':scope > header'));
        return heading.textContent;
      }),
    ).toEqual([
      '# Whoami',
      'CAT ~/.NOW',
      'LS -LA ~/RESPONSIBILITIES',
      '$ cat src/lib/with-retry.ts',
      'NPM LIST --GLOBAL',
    ]);
    expect(screen.getByRole('heading', { level: 2, name: /About/ })).toBeTruthy();
  });

  it('server-renders the Senior status in the role typer, approved principles and all nine responsibilities', () => {
    render(<About locale={SITE_LOCALE.en} />);
    expect(screen.getAllByRole('status').map((n) => n.textContent)).toContain('Senior');
    expect(screen.getByText(/LCP, INP, CLS and bundle size/)).toBeTruthy();
    expect(screen.getByText(/Evals before shipping/)).toBeTruthy();
    expect(screen.queryByText(/WCAG 2.2 AA, WAI-ARIA/)).toBeNull();
    const responsibilities = screen.getByRole('region', {
      name: SCROLL_REGION_LABELS[SITE_LOCALE.en]['sec-responsibilities'],
    });
    expect(responsibilities?.querySelectorAll('[data-file]')).toHaveLength(9);
    expect(screen.getByText('backend-and-data')).toBeTruthy();
    expect(screen.getByText('performance-optimization')).toBeTruthy();
    expect(screen.getByText('taste-and-judgment')).toBeTruthy();
  });

  it('types the role in the page language', () => {
    const doc = document.createElement('div');
    doc.innerHTML = renderToStaticMarkup(<About locale={SITE_LOCALE.pt} />);
    expect(doc.querySelector('[data-role-pill]')?.textContent).toBe('[Sênior]');
    expect(getByRole(doc, 'status')).toHaveTextContent('Sênior');
  });

  it('keeps the full Open to line in the server HTML with the pill in a width-reserving slot', () => {
    const doc = new DOMParser().parseFromString(
      renderToStaticMarkup(<About locale={SITE_LOCALE.en} />),
      'text/html',
    );
    const line = doc.querySelector('.ab-prose p:has(.ab-role)');
    const { role, statusPrefix, statusSuffix } = aboutContent[SITE_LOCALE.en].whoami;
    const visible = line?.querySelector('[data-role-pill]');
    expect(visible?.textContent).toBe(`[${role}]`);
    expect(line?.querySelector('.role-typer-sizer')?.getAttribute('data-role-text')).toBe(
      `[${role}]`,
    );
    expect(line?.textContent).toContain(`${statusPrefix}[${role}]`);
    expect(line?.textContent).toContain(statusSuffix);
    expect(visible?.getAttribute('aria-hidden')).toBe('true');
    expect(
      line?.querySelector('.min-w-\\[9em\\]'),
      'the fixed 9em reservation left a gap between the badge and the rest of the line',
    ).toBeNull();
    expect(doc.querySelectorAll('h1')).toHaveLength(0);
  });

  it('links the current employer in the Currently row', () => {
    render(<About locale={SITE_LOCALE.en} />);
    const row = screen.getByText('Currently').parentElement;
    if (!row) throw new Error('Currently row is missing');
    const links = within(row).getAllByRole('link');
    expect(links).toHaveLength(1);
    expect(links[0]?.getAttribute('href')).toBe(profile.currentEmployer.url);
    expect(links[0]?.getAttribute('target')).toBe('_blank');
    expect(links[0]?.getAttribute('rel')).toBe('noopener noreferrer');
    expect(links[0]?.textContent).toContain(profile.currentEmployer.name);
    const panel = screen
      .getByRole('heading', { name: aboutContent[SITE_LOCALE.en].now.title })
      .closest('.panel');
    expect(within(panel as HTMLElement).getAllByRole('link')).toHaveLength(1);
  });

  it('lists nine r106 ls -la rows with no extra legend lines', () => {
    render(<About locale={SITE_LOCALE.en} />);
    const responsibilities = screen.getByRole('region', {
      name: SCROLL_REGION_LABELS[SITE_LOCALE.en]['sec-responsibilities'],
    });
    expect(
      responsibilities.closest('.panel')?.querySelector('[data-legend="true"]'),
      'r106 shows only the listing; the legend wrapped into broken rows',
    ).toBeNull();
    expect(responsibilities?.querySelectorAll('[data-file]')).toHaveLength(9);
  });

  it('offers the full repo link in the code panel header and no copy control', () => {
    render(<About locale={SITE_LOCALE.en} />);
    const panel = screen
      .getByRole('heading', { name: '$ cat src/lib/with-retry.ts' })
      .closest('.panel');
    const link = screen.getByRole('link', {
      name: `${aboutContent[SITE_LOCALE.en].code.repoLabel} ${aboutContent[SITE_LOCALE.en].code.repoNewTabNote}`,
    });
    expect(
      link.getAttribute('aria-label'),
      'WCAG 2.5.3: the name comes from the visible text',
    ).toBeNull();
    expect(
      panel?.querySelector('.panel-head')?.contains(link),
      'the repo link belongs in the panel header, right of the title',
    ).toBe(true);
    expect(
      screen.queryByRole('button', { name: /copy/i }),
      'the decorative code excerpt carries no copy control',
    ).toBeNull();
  });

  it('groups the stack and keeps retry code keyboard accessible on mobile', () => {
    render(<About locale={SITE_LOCALE.en} />);
    const stack = screen.getByRole('heading', { name: 'NPM LIST --GLOBAL' }).closest('.panel');
    expect(stack).not.toBeNull();
    expect(
      within(stack as HTMLElement)
        .getAllByRole('term')
        .map((term) => term.textContent),
    ).toEqual([
      'FRONTEND',
      'BACKEND',
      'AI/LLM',
      'LANGUAGES',
      'UI_KIT',
      'WEB_PLATFORM',
      'DATA',
      'QUALITY',
      'CLOUD',
      'CI_CD',
    ]);
    expect(screen.getByText('EVALS')).toBeTruthy();
    expect(screen.getByText('LANGGRAPH')).toBeTruthy();
    expect(screen.getByText('FASTIFY')).toBeTruthy();
    expect(screen.getByText('STORYBOOK')).toBeTruthy();
    expect(screen.getByText('TANSTACK')).toBeTruthy();
    const code = screen.getByRole('region', { name: 'README code' });
    expect(code.getAttribute('tabindex')).toBe('0');
    expect(code.textContent).toContain('withRetry');
    expect(code.textContent).toContain('Math.random()');
  });

  it('writes each retry statement on one line and indents it by its nesting level', () => {
    render(<About locale={SITE_LOCALE.en} />);
    const code = screen.getByRole('region', {
      name: SCROLL_REGION_LABELS[SITE_LOCALE.en]['sec-readme'],
    });
    const lines = [...code.querySelectorAll('.ab-line')].map((line) => ({
      text: line.textContent,
      level: Number((line as HTMLElement).style.getPropertyValue('--ab-indent') || 0) / INDENT_UNIT,
    }));
    const levelOf = (text: string) => lines.find((line) => line.text?.trim() === text)?.level;
    expect(levelOf('const backoff = base * 2 ** attempt;')).toBe(3);
    expect(levelOf('const jitter = Math.random() * base;')).toBe(3);
    expect(levelOf('return timer(backoff + jitter);')).toBe(3);
    expect(levelOf('if (isFatal?.(err)) throw err;')).toBe(3);
    expect(levelOf('type Op<T> = MonoTypeOperatorFunction<T>;')).toBe(0);
    expect(
      lines.some((line) => line.text?.startsWith('export function withRetry<T>({ max = 5, base')),
    ).toBe(true);
  });

  it('marks the About section as a dock jump target so HOME can move focus to it', () => {
    render(<About locale={SITE_LOCALE.en} />);
    const section = screen.getByRole('region', { name: aboutContent[SITE_LOCALE.en].title });
    expect(section).toHaveAttribute('id', 'sec-readme');
    expect(section).toHaveAttribute('tabindex', '-1');
  });

  it('excludes community tags and evidence links reserved for Career', () => {
    render(<About locale={SITE_LOCALE.en} />);
    expect(screen.queryByText("$ git tag --list 'community/*'")).toBeNull();
    expect(screen.queryByRole('link', { name: /community\/DEVOPSDAYS_CAMPINAS/ })).toBeNull();
    expect(screen.queryByText(/curated \d+(\+)? talks/)).toBeNull();
    expect(screen.queryByText(/open to CFP submissions for 2027/)).toBeNull();
    expect(screen.queryByRole('link', { name: /program/ })).toBeNull();
  });
});
