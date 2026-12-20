import { expect, test, type Page } from '@playwright/test';
import AxeBuilder from '@axe-core/playwright';

interface RouteCheck {
  name: string;
  path: string;
}

const ROUTES: RouteCheck[] = [
  { name: 'Home Ask', path: '/' },
  { name: 'Discover', path: '/discover' },
  { name: 'Accessibility Map', path: '/map' },
  { name: 'Live Pulse', path: '/pulse' },
  { name: 'Assistance & Requests', path: '/assistance' },
  { name: 'Synthetic Demo Library', path: '/demos' },
  { name: 'Onboarding', path: '/onboarding' },
  { name: 'Place Detail (Ruby Hall)', path: '/places/place_ruby_hall_pune' },
  { name: 'Evidence View (Main Gate)', path: '/evidence/ent_ruby_main' },
  { name: 'Guided Capture', path: '/capture' },
  { name: 'Contributor Review', path: '/review/aud_ruby_main' },
  { name: 'Institution Report', path: '/report/aud_ruby_main' },
];

const WCAG_TAGS = ['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa', 'wcag22aa'];
const MIN_TOUCH_TARGET_PX = 48;
const TOUCH_TARGET_TOLERANCE_PX = 0.5;

async function waitForRouteReady(page: Page): Promise<void> {
  const main = page.locator('main#main-content');
  await expect(main).toBeVisible();

  const loadingStatus = page.getByRole('status').filter({ hasText: /loading/i });
  if ((await loadingStatus.count()) > 0) {
    await expect(loadingStatus.first()).toBeHidden({ timeout: 10_000 });
  }

  await page.waitForLoadState('networkidle', { timeout: 2_500 }).catch(() => undefined);
}

interface TouchTargetViolation {
  selector: string;
  label: string;
  width: number;
  height: number;
}

async function findSmallTouchTargets(page: Page): Promise<TouchTargetViolation[]> {
  return page.evaluate(
    ({ minPx, tolerance }) => {
      const violations: TouchTargetViolation[] = [];
      const seen = new Set<Element>();

      const candidates = document.querySelectorAll<HTMLElement>(
        'nav[aria-label="Primary navigation"] a, header a, header button, main button, main a[href], main input[type="search"], main input[type="text"], main select',
      );

      for (const el of candidates) {
        if (seen.has(el)) continue;
        seen.add(el);

        // Skip hidden / visually-hidden / skip links and third-party Google Maps internal chrome
        if (el.classList.contains('skip-link') || el.classList.contains('sr-only')) continue;
        if (el.getAttribute('href') === '#main-content') continue;
        if (el.closest('.gm-style')) continue;
        if (el.hasAttribute('disabled') || el.getAttribute('aria-hidden') === 'true') continue;

        const style = window.getComputedStyle(el);
        if (style.display === 'none' || style.visibility === 'hidden' || style.opacity === '0') {
          continue;
        }

        const rect = el.getBoundingClientRect();
        if (rect.width === 0 || rect.height === 0) continue;

        // Ignore inline prose links embedded directly inside paragraph/list text runs
        if (
          el.tagName === 'A' &&
          el.closest('main') &&
          style.display === 'inline' &&
          (el.parentElement?.tagName === 'P' || el.parentElement?.tagName === 'LI')
        ) {
          continue;
        }

        const tooSmall =
          rect.height < minPx - tolerance || rect.width < minPx - tolerance;

        if (tooSmall) {
          const label =
            el.getAttribute('aria-label') ||
            el.textContent?.trim().replace(/\s+/g, ' ').slice(0, 60) ||
            el.tagName.toLowerCase();

          const idPart = el.id ? `#${el.id}` : '';
          const rolePart = el.getAttribute('role') ? `[role="${el.getAttribute('role')}"]` : '';
          const hrefPart =
            el.tagName === 'A' && el.getAttribute('href')
              ? `[href="${el.getAttribute('href')}"]`
              : '';

          violations.push({
            selector: `${el.tagName.toLowerCase()}${idPart}${rolePart}${hrefPart}`,
            label,
            width: Math.round(rect.width * 10) / 10,
            height: Math.round(rect.height * 10) / 10,
          });
        }
      }

      return violations;
    },
    { minPx: MIN_TOUCH_TARGET_PX, tolerance: TOUCH_TARGET_TOLERANCE_PX },
  );
}

for (const route of ROUTES) {
  test.describe(`A11y audit: ${route.name} (${route.path})`, () => {
    test('passes WCAG 2.2 AA axe-core, skip link, focus-not-obscured, touch targets, and 390px overflow gates', async ({
      page,
    }) => {
      const pageErrors: string[] = [];
      page.on('pageerror', (err) => pageErrors.push(err.message));

      await page.goto(route.path);
      await waitForRouteReady(page);

      // 1. Landmarks & single primary heading
      await expect(page.locator('main#main-content')).toHaveCount(1);
      await expect(page.locator('main#main-content h1').first()).toBeVisible();

      // 2. Skip-to-main-content link works AND first focusable target in main is NOT obscured by sticky header (WCAG 2.4.11)
      // Scroll down first to simulate real scrolled state before invoking skip link
      await page.evaluate(() => window.scrollTo(0, 320));
      const skipLink = page.locator('a[href="#main-content"]');
      await expect(skipLink).toHaveCount(1);
      await skipLink.focus();
      await expect(skipLink).toBeFocused();
      await skipLink.press('Enter');
      await expect(page.locator('#main-content')).toBeFocused();

      await page.keyboard.press('Tab');
      const focusCheck = await page.evaluate(() => {
        const active = document.activeElement as HTMLElement | null;
        if (!active || active === document.body) {
          return { ok: true, detail: 'no-active-element' };
        }
        const rect = active.getBoundingClientRect();
        const header = document.querySelector('header');
        const headerBottom = header ? header.getBoundingClientRect().bottom : 0;
        const cx = Math.min(window.innerWidth - 2, Math.max(2, rect.left + rect.width / 2));
        const cy = Math.min(window.innerHeight - 2, Math.max(2, rect.top + rect.height / 2));
        const hit = document.elementFromPoint(cx, cy);
        const obscuredByHeader = Boolean(header && hit && header.contains(hit) && !header.contains(active));
        const topHiddenUnderHeader = Boolean(!header?.contains(active) && rect.top < headerBottom - 1);
        return {
          ok: !obscuredByHeader && !topHiddenUnderHeader,
          detail: `active=${active.tagName}(${active.textContent?.trim().slice(0, 30)}), rectTop=${Math.round(rect.top)}, headerBottom=${Math.round(headerBottom)}, obscuredByHeader=${obscuredByHeader}`,
        };
      });
      expect(
        focusCheck.ok,
        `Focused element after skip-link + Tab was obscured by sticky header on ${route.path}: ${focusCheck.detail}`,
      ).toBe(true);

      // 3. No horizontal overflow at 390px mobile width
      const overflow = await page.evaluate(() => ({
        scrollWidth: document.documentElement.scrollWidth,
        innerWidth: window.innerWidth,
      }));
      expect(
        overflow.scrollWidth,
        `Horizontal overflow on ${route.path}: scrollWidth=${overflow.scrollWidth}px > innerWidth=${overflow.innerWidth}px`,
      ).toBeLessThanOrEqual(overflow.innerWidth + 1);

      // 4. Touch target size heuristic (>= 48x48px)
      const smallTargets = await findSmallTouchTargets(page);
      expect(
        smallTargets,
        `Touch target(s) below ${MIN_TOUCH_TARGET_PX}px on ${route.path}:\n${smallTargets
          .map((t) => `  - ${t.selector} "${t.label}" (${t.width}x${t.height}px)`)
          .join('\n')}`,
      ).toEqual([]);

      // 5. axe-core WCAG 2.2 AA: 0 serious or critical violations
      const results = await new AxeBuilder({ page }).withTags(WCAG_TAGS).analyze();
      const blockingViolations = results.violations.filter(
        (v) => v.impact === 'serious' || v.impact === 'critical',
      );

      const formattedViolations = blockingViolations
        .map((v) => {
          const nodes = v.nodes
            .map(
              (n) =>
                `      target: ${n.target.join(', ')}\n      html: ${n.html}\n      summary: ${(n.failureSummary ?? '').replace(/\n/g, ' ')}`,
            )
            .join('\n');
          return `  [${v.impact?.toUpperCase()}] ${v.id}: ${v.help}\n    helpUrl: ${v.helpUrl}\n${nodes}`;
        })
        .join('\n');

      expect(
        blockingViolations,
        `Blocking axe-core violations on ${route.path} (${blockingViolations.length}):\n${formattedViolations}`,
      ).toEqual([]);

      // 6. No uncaught runtime errors while rendering route
      expect(pageErrors, `Uncaught pageerror(s) on ${route.path}: ${pageErrors.join(' | ')}`).toEqual([]);
    });
  });
}
