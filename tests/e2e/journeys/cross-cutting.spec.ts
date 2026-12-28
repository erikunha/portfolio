import { DEFERRED_SECTION_COUNT } from '@/__tests__/helpers/deferred-sections';
import { FRAME_DEADLINE_MS, settleFrames } from '@/tests/e2e/_helpers/geometry';
import { waitForHydration } from '@/tests/e2e/_helpers/hydration';
import { withContext } from '@/tests/e2e/_helpers/manual-context';
import { installMockBackend } from '@/tests/e2e/_helpers/mock-backend';
import { freezeMotion } from '@/tests/e2e/_helpers/motion';
import { trackPendingRequests } from '@/tests/e2e/_helpers/pending-requests';
import { scrollToCenter } from '@/tests/e2e/_helpers/scroll';
import { gotoSettled } from '@/tests/e2e/_helpers/streamed';
import { expect, type Page, test } from '@/tests/e2e/_helpers/test';

const SHELL_INPUT = '[aria-label="shell command"]';
const KEYSTROKE_COMMIT_BUDGET_MS = 50;
const KEYSTROKE_SAMPLES = 5;
const LONG_TASK_MS = 100;
const LONG_TASK_BLOCK_MS = 150;
const IDLE_TIMEOUT_MS = 2_000;

type LongTaskWindow = Window & {
  __longTasks: PerformanceEntry[];
  __longTaskObserver: PerformanceObserver;
};

async function openHydratedShell(page: Page) {
  await installMockBackend(page, { log: 'accept', forget: 'happy' });
  await gotoSettled(page, '/');
  await page.waitForSelector(SHELL_INPUT, { state: 'visible' });
  await waitForHydration(page, SHELL_INPUT);
}

async function expectKeystrokeStaysResponsive(page: Page) {
  const input = page.locator(SHELL_INPUT);
  await input.focus();
  await expect(input).toHaveValue('');
  // requestIdleCallback is missing from WebKit, which settles on two frames instead.
  const settledOnIdle = await page.evaluate(
    (timeout) =>
      new Promise<boolean>((resolve) => {
        if ('requestIdleCallback' in window) {
          requestIdleCallback(() => resolve(true), { timeout });
          return;
        }
        resolve(false);
      }),
    IDLE_TIMEOUT_MS,
  );
  if (!settledOnIdle) await settleFrames(page, 2, 'the settle before the measured keystroke');

  // The Long Tasks API is Chromium only. Elsewhere the dispatch budget below is the whole guard:
  // it reads the same main-thread cost from the synchronous commit, with no observer.
  const observesLongTasks = await page.evaluate(() => {
    if (!PerformanceObserver.supportedEntryTypes.includes('longtask')) return false;
    const scoped = window as unknown as LongTaskWindow;
    scoped.__longTasks = [];
    scoped.__longTaskObserver = new PerformanceObserver((list) => {
      scoped.__longTasks.push(...list.getEntries());
    });
    scoped.__longTaskObserver.observe({ type: 'longtask' });
    return true;
  });

  const samples = await page.evaluate(
    ({ selector, count }) => {
      const el = document.querySelector(selector) as HTMLInputElement | null;
      if (!el) throw new Error('shell input not found');
      const proto = Object.getPrototypeOf(el) as HTMLInputElement;
      const setter = Object.getOwnPropertyDescriptor(proto, 'value')?.set;
      const elapsed: number[] = [];
      const committed: boolean[] = [];
      for (let index = 0; index < count; index += 1) {
        const start = performance.now();
        setter?.call(el, String.fromCharCode(97 + index));
        el.dispatchEvent(new Event('input', { bubbles: true }));
        elapsed.push(performance.now() - start);
        committed.push(el.parentElement?.children.length === 1);
      }
      return { elapsed, committed };
    },
    { selector: SHELL_INPUT, count: KEYSTROKE_SAMPLES },
  );

  const slowest = Math.max(...samples.elapsed);
  expect(
    slowest,
    `keystroke -> DOM commit should be <${KEYSTROKE_COMMIT_BUDGET_MS}ms (slowest of ${KEYSTROKE_SAMPLES} samples: ${samples.elapsed.map((s) => s.toFixed(1)).join(', ')}ms). The window ends when the dispatch returns: the shell commits the value inside the event, and the placeholder is already gone by then, so the reading is the commit and not the runner's next frame. Every sample is judged, the first one included, because the first keystroke is the one a user feels.`,
  ).toBeLessThan(KEYSTROKE_COMMIT_BUDGET_MS);
  expect(
    samples.committed.every(Boolean),
    `every keystroke must commit inside its own dispatch: ${JSON.stringify(samples.committed)}`,
  ).toBe(true);

  await expect(input).toHaveValue('e');

  if (!observesLongTasks) return;
  const longTasks = await page.evaluate(() => {
    const scoped = window as unknown as LongTaskWindow;
    return [...scoped.__longTasks, ...scoped.__longTaskObserver.takeRecords()].map((task) =>
      task.toJSON(),
    );
  });
  const offenders = longTasks.filter((task) => task.duration > LONG_TASK_MS);
  expect(offenders, `Long tasks >100ms during keystroke: ${JSON.stringify(offenders)}`).toEqual([]);
}

test.describe('cross-cutting', { tag: '@cross-browser' }, () => {
  test('0: below-fold sections actually resolve to content-visibility: auto', async ({ page }) => {
    await installMockBackend(page, { log: 'accept', forget: 'happy' });
    await page.goto('/');
    await page.waitForSelector('section.module-deferred', { state: 'attached' });

    const resolved = await page.evaluate(() => {
      const deferred = Array.from(document.querySelectorAll('section.module-deferred'));
      return {
        count: deferred.length,
        notAuto: deferred
          .filter((el) => getComputedStyle(el).contentVisibility !== 'auto')
          .map((el) => el.id),
      };
    });

    expect(
      resolved.count,
      `exactly ${DEFERRED_SECTION_COUNT} sections must carry .module-deferred. A >= floor let a silent drop of up to 2 sections pass: they render eagerly and forfeit their share of the ~840ms mobile style+layout deferral with every gate green. Zero means the \`defer\` prop stopped emitting the class entirely.`,
    ).toBe(DEFERRED_SECTION_COUNT);
    expect(
      resolved.notAuto,
      'these deferred sections did NOT compute to content-visibility: auto. A source-text test cannot catch this: the declaration can be present in a components-*.css partial yet lose the cascade (a later same-specificity rule, a duplicate declaration inside the block, a higher-specificity `section.module-deferred`, an !important, a cross-file @layer, or an inline style). This asserts what the browser actually resolved.',
    ).toEqual([]);
  });

  test('1: skip-to-content link is the first focusable element + targets #main-content', async ({
    page,
  }) => {
    await installMockBackend(page, { log: 'accept', forget: 'happy' });
    await page.goto('/');
    await page.waitForSelector('main#main-content', { state: 'attached' });

    const firstFocusableIsSkipLink = await page.evaluate(() => {
      const focusableSelector =
        'a[href], button:not([disabled]), input:not([disabled]), select:not([disabled]), textarea:not([disabled]), [tabindex]:not([tabindex="-1"])';
      const first = document.querySelector(focusableSelector);
      if (!(first instanceof HTMLAnchorElement)) return { ok: false, tag: first?.tagName };
      return {
        ok: first.classList.contains('skip-to-content'),
        tag: first.tagName,
        href: first.getAttribute('href'),
      };
    });
    expect(
      firstFocusableIsSkipLink.ok,
      `first focusable was ${JSON.stringify(firstFocusableIsSkipLink)}`,
    ).toBe(true);
    expect(firstFocusableIsSkipLink.href).toBe('#main-content');

    const skipLink = page.locator('a.skip-to-content');
    await skipLink.focus();
    await expect(skipLink).toBeFocused();
    await skipLink.press('Enter');

    await expect.poll(() => page.url()).toMatch(/#main-content$/);

    const main = page.locator('main#main-content');
    await expect(main).toHaveAttribute('tabindex', '-1');
  });

  test('2: CSP does not block any same-origin asset', async ({ page, baseURL }, testInfo) => {
    if (baseURL === undefined)
      throw new Error('the project has no baseURL to compare origins with');
    const appOrigin = new URL(baseURL).origin;
    const sameOriginFailures: { url: string; reason: string }[] = [];
    page.on('requestfailed', (req) => {
      const url = req.url();
      let sameOrigin = false;
      try {
        sameOrigin = new URL(url).origin === appOrigin;
      } catch {
        sameOrigin = false;
      }
      if (!sameOrigin) return;
      const reason = req.failure()?.errorText ?? '';
      if (reason.includes('ABORTED')) return;
      sameOriginFailures.push({ url, reason });
    });

    const sameOriginBadResponses: { url: string; status: number }[] = [];
    page.on('response', (resp) => {
      const url = resp.url();
      let sameOrigin = false;
      try {
        sameOrigin = new URL(url).origin === appOrigin;
      } catch {
        sameOrigin = false;
      }
      if (!sameOrigin) return;
      const status = resp.status();
      if (status >= 400 && status !== 401 && status !== 403) {
        sameOriginBadResponses.push({ url, status });
      }
    });

    await installMockBackend(page, { log: 'accept', forget: 'happy' });
    const requests = trackPendingRequests(page);
    await page.goto('/');
    await waitForHydration(page, 'footer');
    await requests.answered();

    const motionAttr = await page.evaluate(() => document.body.dataset.motion ?? null);
    expect(motionAttr, 'inline bootstrap must set body[data-motion]').toMatch(/^(full|reduce)$/);

    await page.evaluate(() => document.fonts.ready);
    const fontStatuses = await page.evaluate(() =>
      Array.from(document.fonts).map((f) => ({ family: f.family, status: f.status })),
    );
    const failedFonts = fontStatuses.filter(
      (f) => f.status === 'error' && !f.family.endsWith(' Fallback'),
    );
    expect(failedFonts, `Self-hosted fonts failed to load: ${JSON.stringify(failedFonts)}`).toEqual(
      [],
    );

    const cspFailures = sameOriginFailures.filter(({ reason }) =>
      /csp|content security policy|blocked/i.test(reason),
    );
    expect(
      cspFailures,
      `Same-origin requests blocked by CSP:\n${cspFailures.map((f) => `  ${f.url} -> ${f.reason}`).join('\n')}`,
    ).toEqual([]);

    const otherFailures = sameOriginFailures.filter(
      (f) => !cspFailures.includes(f) && !/devtools|hot-update/i.test(f.url),
    );
    expect(
      otherFailures,
      `Same-origin requests failed for non-CSP reasons:\n${otherFailures.map((f) => `  ${f.url} -> ${f.reason}`).join('\n')}`,
    ).toEqual([]);

    const failedAssets = sameOriginBadResponses.filter(
      ({ url }) => !/hot-update|favicon\.ico/i.test(url),
    );
    expect(
      failedAssets,
      `Same-origin assets returned 4xx/5xx:\n${failedAssets.map((f) => `  ${f.url} -> ${f.status}`).join('\n')}`,
    ).toEqual([]);

    const docResp = await page.request.get('/');
    const csp = docResp.headers()['content-security-policy'] ?? '';
    expect(csp, `${testInfo.project.name}: CSP header should be present`).toContain('script-src');
    expect(csp).toContain("'self'");
  });

  test('3: the MOTION switch off disables decorative animations', async ({ browser }) => {
    await withContext(browser, {}, async (context) => {
      await freezeMotion(context);
      const page = await context.newPage();
      await installMockBackend(page, { log: 'accept', forget: 'happy' });
      await page.goto('/');
      await page.waitForSelector('[data-testid="hero-name"]', { state: 'attached' });

      await expect.poll(() => page.evaluate(() => document.body.dataset.motion)).toBe('reduce');

      const selectors = [
        '[data-testid="crt-flicker"]',
        '[data-testid="crt-scan-beam"]',
        '[data-testid="crt-noise"]',
      ];
      let asserted = 0;
      for (const selector of selectors) {
        const el = page.locator(selector).first();
        const exists = (await el.count()) > 0;
        if (!exists) continue;
        const result = await el.evaluate((node) => {
          const cs = getComputedStyle(node);
          return {
            animationName: cs.animationName,
            animationPlayState: cs.animationPlayState,
            opacity: cs.opacity,
          };
        });
        const disabled =
          result.animationName === 'none' ||
          result.animationPlayState === 'paused' ||
          Number(result.opacity) === 0;
        expect(
          disabled,
          `${selector} should be motion-suppressed while the MOTION switch is off (got ${JSON.stringify(result)})`,
        ).toBe(true);
        asserted++;
      }
      expect(asserted, 'expected to find at least one decorative CRT element').toBeGreaterThan(0);
    });
  });

  test('4: shell input INP guard: keystroke commits <50ms with no long task >100ms', {
    tag: '@timing',
  }, async ({ page }) => {
    await openHydratedShell(page);
    await expectKeystrokeStaysResponsive(page);
  });

  test('4b: a long task that ended before the keystroke is not charged to it', {
    tag: '@timing',
  }, async ({ page }) => {
    await openHydratedShell(page);
    await page.evaluate((blockMs) => {
      const end = performance.now() + blockMs;
      while (performance.now() < end) {
        Math.sqrt(end);
      }
    }, LONG_TASK_BLOCK_MS);
    await expectKeystrokeStaysResponsive(page);
  });

  test(
    '5: motion toggle INP guard: click commits under 200ms (two rAF cycles)',
    {
      tag: '@timing',
    },
    async ({ page }, testInfo) => {
      test.skip(
        testInfo.project.name.includes('mobile'),
        'the motion toggle button is display:none on mobile projects, so there is no control to click',
      );
      test.skip(
        testInfo.project.name.startsWith('webkit-'),
        'the toggle repaints every CRT layer, and Linux WebKit paints in software, so the frame measures the effects; chromium holds the commit bound',
      );

      await installMockBackend(page, { log: 'accept', forget: 'happy' });
      await page.goto('/');
      await page.waitForSelector('button[data-motion]', { state: 'visible' });

      const { elapsedMs, motionFlipped } = await page.evaluate(async (frameDeadlineMs) => {
        const btn = document.querySelector<HTMLButtonElement>('button[data-motion]');
        if (btn?.tagName !== 'BUTTON')
          throw new Error('button[data-motion] not found after hydration');
        const before = document.body.dataset.motion;
        const t0 = performance.now();
        btn.click();
        await new Promise<void>((resolve, reject) => {
          const deadline = setTimeout(() => {
            reject(
              new Error(
                `the frames after the motion toggle click did not arrive within ${frameDeadlineMs}ms`,
              ),
            );
          }, frameDeadlineMs);
          requestAnimationFrame(() =>
            requestAnimationFrame(() => {
              clearTimeout(deadline);
              resolve();
            }),
          );
        });
        return {
          elapsedMs: performance.now() - t0,
          motionFlipped: document.body.dataset.motion !== before,
        };
      }, FRAME_DEADLINE_MS);

      expect(motionFlipped, 'motion toggle click must flip body[data-motion]').toBe(true);
      expect(
        elapsedMs,
        `motion toggle → next paint should be <200ms (got ${elapsedMs.toFixed(1)}ms)`,
      ).toBeLessThan(200);
    },
  );

  test('7: mono font ships font-display:swap and preloads (first-paint render guarantee)', async ({
    page,
  }) => {
    await installMockBackend(page, { log: 'accept', forget: 'happy' });
    await page.goto('/');
    await page.evaluate(() => document.fonts.ready);

    const monoDisplays = await page.evaluate(() =>
      Array.from(document.fonts)
        .filter((f) => {
          const family = f.family.replace(/^["']|["']$/g, '');
          return /mono/i.test(family) && !/ Fallback$/.test(family);
        })
        .map((f) => f.display),
    );
    expect(monoDisplays.length, 'self-hosted mono faces must be registered').toBeGreaterThan(0);
    expect(
      monoDisplays,
      `every mono face must use font-display:swap, got ${JSON.stringify(monoDisplays)}`,
    ).toEqual(monoDisplays.map(() => 'swap'));

    const fontPreloads = await page.evaluate(() =>
      Array.from(document.querySelectorAll<HTMLLinkElement>('link[rel="preload"][as="font"]')).map(
        (l) => l.href,
      ),
    );
    expect(
      fontPreloads.filter((h) => /jetbrains[-_]mono.*\.woff2(\?|$)/i.test(h)),
      `expected >=1 JetBrains Mono woff2 preload in <head>, got ${JSON.stringify(fontPreloads)}`,
    ).not.toEqual([]);
  });

  test('8: body resolves to the self-hosted mono family, not bare monospace (cascade guard)', async ({
    page,
  }) => {
    await installMockBackend(page, { log: 'accept', forget: 'happy' });
    await page.goto('/');
    await page.evaluate(() => document.fonts.ready);
    const resolved = await page.evaluate(() => ({
      bodyFontFamily: getComputedStyle(document.body).fontFamily,
      realMonoUsable: document.fonts.check('16px mono'),
    }));
    expect(resolved.realMonoUsable, 'self-hosted mono face must be loaded').toBe(true);
    expect(
      resolved.bodyFontFamily,
      `body must resolve to the next/font "mono" face first, got ${resolved.bodyFontFamily}`,
    ).toMatch(/^["']?mono["']?\s*(,|$)/);
  });
});

test('footer is server-rendered and boot output is decorative under reduced motion', {
  tag: '@cross-browser',
}, async ({ page, browser }) => {
  await withContext(browser, { javaScriptEnabled: false }, async (noScript) => {
    const staticPage = await noScript.newPage();
    await staticPage.goto('/');
    await expect(
      staticPage.locator('footer').getByRole('navigation', { name: 'Site map' }),
      'the footer site map is in the server HTML, before any script runs',
    ).toHaveCount(1);
  });

  await installMockBackend(page, { log: 'accept', forget: 'happy' });
  await freezeMotion(page);
  await page.goto('/');
  await expect(page.locator('.hero-boot-desktop')).toHaveAttribute('aria-hidden', 'true');
  await expect(page.locator('.hero-boot-mobile')).toHaveAttribute('aria-hidden', 'true');
  const footer = page.locator('footer');
  await scrollToCenter(footer);
  await expect(footer.getByRole('navigation', { name: 'Site map' })).toBeVisible();
  await expect(footer.locator('canvas')).toHaveCount(0);
  await expect(footer.locator('.footer-dmesg')).toHaveAttribute('aria-hidden', 'true');
  await footer.getByRole('link', { name: 'press R to reboot, back to top' }).click();
  await expect(page.locator('[data-testid="hero-name"]:visible')).toBeFocused();
});
