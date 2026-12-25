import { expect, type Page, test } from '@/tests/e2e/_helpers/test';
import { renderEverything } from '@/tests/e2e/_helpers/words';

const RETURN_BUDGET_MS = 10_000;
const STEP_LIMIT = 5;
const SHORT_TIMER_MS = 1_000;
const GROWTH_INTERVAL_MS = 5;
const SECTION_HEIGHT = '1500px';
const STILL_GROWING = /still growing after 5 scroll steps/;

async function show(page: Page, body: string): Promise<void> {
  await page.setContent(`<!doctype html><html><body>${body}</body></html>`);
}

test.describe('renderEverything walks content that arrives while it scrolls', {
  tag: '@cross-browser',
}, () => {
  test('a section appended when the end is reached is scrolled into view, with no animation frame', async ({
    page,
  }) => {
    await show(
      page,
      `<style>section { height: 1500px; } .edge { height: 1px; }</style>
      <main><section id="first">first</section><section id="second">second</section><div class="edge" id="end"></div></main>
      <script>
        window.seen = [];
        const main = document.querySelector('main');
        const observer = new IntersectionObserver((entries) => {
          for (const entry of entries) {
            if (!entry.isIntersecting || window.seen.includes(entry.target.id)) continue;
            window.seen.push(entry.target.id);
            if (entry.target.id !== 'end') continue;
            const late = document.createElement('section');
            late.id = 'late';
            late.textContent = 'late';
            const lateEnd = document.createElement('div');
            lateEnd.id = 'late-end';
            lateEnd.className = 'edge';
            main.append(late, lateEnd);
            observer.observe(late);
            observer.observe(lateEnd);
          }
        });
        for (const element of document.querySelectorAll('section, .edge')) observer.observe(element);
      </script>`,
    );
    await page.evaluate(() => {
      window.requestAnimationFrame = () => 0;
    });

    const started = Date.now();
    await renderEverything(page);

    expect(Date.now() - started).toBeLessThan(RETURN_BUDGET_MS);
    expect(
      await page.evaluate(() => [...(window as unknown as { seen: string[] }).seen].sort()),
      'the region that loads when the end is reached is part of the page the word checks read',
    ).toEqual(['end', 'first', 'late', 'late-end', 'second']);
  });

  test('a frame slower than every short timer still counts what it brings into view', async ({
    page,
  }) => {
    await show(
      page,
      `<style>section { height: ${SECTION_HEIGHT}; } .edge { height: 1px; }</style>
      <main><section>first</section><div class="edge"></div></main>
      <script>
        window.lateSeen = false;
        const late = document.createElement('section');
        const observer = new IntersectionObserver((entries) => {
          for (const entry of entries) {
            if (!entry.isIntersecting) continue;
            if (entry.target === late) window.lateSeen = true;
            else document.querySelector('main').append(late);
          }
        });
        observer.observe(document.querySelector('.edge'));
        observer.observe(late);
      </script>`,
    );
    await page.evaluate((shortTimerMs) => {
      const realTimeout = window.setTimeout.bind(window);
      window.requestAnimationFrame = () => 0;
      window.setTimeout = ((run: () => void, delay = 0) => {
        if (delay > shortTimerMs) return realTimeout(run, delay);
        queueMicrotask(run);
        return 0;
      }) as typeof window.setTimeout;
    }, SHORT_TIMER_MS);

    await renderEverything(page);

    expect(
      await page.evaluate(() => (window as unknown as { lateSeen: boolean }).lateSeen),
      'the walk moves on when the browser reports what is in view, not when a timer runs out',
    ).toBe(true);
  });

  test('no frame is painted while the page is walked, and painting returns after', async ({
    page,
  }) => {
    await show(
      page,
      `<style>section { height: ${SECTION_HEIGHT}; }</style>
      <main><section>first</section><section>second</section><section>third</section></main>
      <script>
        window.paintedAtScroll = [];
        window.addEventListener('scroll', () => {
          window.paintedAtScroll.push(getComputedStyle(document.querySelector('main')).visibility);
        });
      </script>`,
    );

    await renderEverything(page);

    const seen = await page.evaluate(() => ({
      atScroll: [...(window as unknown as { paintedAtScroll: string[] }).paintedAtScroll],
      after: getComputedStyle(document.querySelector('main') as Element).visibility,
    }));
    expect(seen.atScroll.length, 'the walk scrolled the page').toBeGreaterThan(0);
    expect(
      new Set(seen.atScroll),
      'a scroll on a painted page makes the main thread wait for the compositor to raster the frame, seconds on a loaded machine',
    ).toEqual(new Set(['hidden']));
    expect(seen.after, 'the page the word checks read is the page the visitor sees').toBe(
      'visible',
    );
  });

  test('a page that never stops growing is refused and left painted', async ({ page }) => {
    await show(
      page,
      `<style>section { height: ${SECTION_HEIGHT}; }</style>
      <main><section>first</section></main>
      <script>
        setInterval(() => {
          const more = document.createElement('section');
          more.textContent = 'more';
          document.querySelector('main').append(more);
        }, ${GROWTH_INTERVAL_MS});
      </script>`,
    );

    await expect(
      renderEverything(page, STEP_LIMIT),
      'a walk that re-reads the height needs a bound or it never returns',
    ).rejects.toThrow(STILL_GROWING);
    expect(
      await page.evaluate(
        () => getComputedStyle(document.querySelector('main') as Element).visibility,
      ),
    ).toBe('visible');
  });
});
