import { expect, test } from '@playwright/test';
import AxeBuilder from '@axe-core/playwright';

const WCAG_TAGS = ['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa', 'wcag22aa'];

test.describe('Provenance-Aware Latest Available Information UI', () => {
  test.use({ serviceWorkers: 'block' });
  test('1. Audited place shows provenance metadata and Driver Handoff provenance badge', async ({
    page,
  }) => {
    await page.goto('/places/place_ruby_hall_pune');
    await expect(page.getByTestId('latest-available-info-card')).toBeVisible();
    await expect(page.getByTestId('provenance-item-verified_audit')).toBeVisible();
    await expect(page.getByTestId('driver-pin-provenance')).toBeVisible();
  });

  test('2. Unverified place renders Latest Available Info with IST timestamp, safety notice, and passes WCAG 2.2 AA', async ({
    page,
  }) => {
    await page.route(/\/api\/places\/place_unverified_demo\/summary/, async (route) => {
      await route.fulfill({
        status: 200,
        contentType: 'application/json',
        body: JSON.stringify({
          place: {
            placeId: 'place_unverified_demo',
            name: 'Demo Civic Complex',
            formattedAddress: 'FC Road, Pune',
            location: { lat: 18.52, lng: 73.84 },
            googleAccessibilityOptions: {
              wheelchairAccessibleEntrance: true,
              wheelchairAccessibleParking: false,
            },
            updatedAt: '2026-12-20T01:57:00.000Z',
          },
          profile: {
            preset: 'manual_wheelchair',
            thresholds: {
              maxStepCount: 0,
              maxStepHeightCm: 2,
              canUseSteepRampAlone: false,
              needsHandrails: false,
              needsTactilePaving: false,
              needsGoodLighting: false,
              minWidthCm: 90,
              maxWalkMeters: 200,
            },
            language: 'en',
            speechRate: 1,
            handsFree: false,
          },
          overallVerdict: {
            status: 'unknown',
            oneLineReason: 'No entrances checked yet for this place.',
            decidingFindings: [],
            isStale: false,
            daysSinceChecked: null,
            checkedAt: null,
          },
          bestEntranceId: null,
          entrances: [],
          googleMapsBaseline: {
            wheelchairAccessibleEntrance: true,
            wheelchairAccessibleParking: false,
          },
          latestInfo: {
            hasVerifiedAudit: false,
            hasRecentPulse: false,
            primarySourceType: 'google_places',
            headline: 'No verified entrance audit is available yet.',
            safetyNotice: 'The entrance-to-drop-off route has not been independently verified.',
            freshnessSummary: 'No recent updates',
            retrievedAt: '2026-12-20T01:57:00.000Z',
            items: [
              {
                id: 'google_place_unverified_demo',
                sourceType: 'google_places',
                sourceName: 'Google Places API (New)',
                summary: 'Google Places lists a wheelchair-accessible entrance.',
                details: ['Google Places lists a wheelchair-accessible entrance.'],
                retrievedAt: '2026-12-20T01:57:00.000Z',
                confidence: 'low',
                verificationStatus: 'external_unverified',
                freshnessLabel: 'retrieved_now',
                sourceUrl: 'https://maps.google.com/?cid=999',
              },
            ],
          },
        }),
      });
    });

    for (const vp of [
      { name: 'desktop', width: 1440, height: 900 },
      { name: 'mobile', width: 390, height: 844 },
    ]) {
      await page.setViewportSize({ width: vp.width, height: vp.height });
      await page.goto('/places/place_unverified_demo');

      const card = page.getByTestId('latest-available-info-card');
      await expect(card).toBeVisible();
      await expect(card).toContainText('No verified entrance audit is available yet.');
      await expect(card).toContainText('The entrance-to-drop-off route has not been independently verified.');
      await expect(card).toContainText('Google Places lists a wheelchair-accessible entrance.');
      await expect(card).toContainText('IST');
      await expect(card).toContainText('No recent updates');
      await expect(card).toContainText('External · Unverified');

      const overflow = await page.evaluate(
        () => document.documentElement.scrollWidth - window.innerWidth,
      );
      expect(overflow).toBeLessThanOrEqual(1);

      const axe = await new AxeBuilder({ page }).withTags(WCAG_TAGS).analyze();
      const serious = axe.violations.filter(
        (v) => v.impact === 'serious' || v.impact === 'critical',
      );
      expect(
        serious,
        `${vp.name} unverified provenance axe violations: ${JSON.stringify(serious.map((v) => v.id))}`,
      ).toEqual([]);
    }
  });
});
