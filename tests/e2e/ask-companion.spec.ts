import { expect, test, type Page } from '@playwright/test';
import AxeBuilder from '@axe-core/playwright';

const WCAG_TAGS = ['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa', 'wcag22aa'];
const MIN_TOUCH_TARGET_PX = 48;
const TOUCH_TARGET_TOLERANCE_PX = 0.5;

async function assertCardTouchTargets(page: Page): Promise<void> {
  const violations = await page.evaluate(
    ({ minPx, tolerance }) => {
      const card = document.querySelector('[data-testid="ask-companion-card"]');
      if (!card) return [{ label: 'companion card missing', width: 0, height: 0 }];
      const found: Array<{ label: string; width: number; height: number }> = [];
      for (const el of card.querySelectorAll<HTMLElement>('button, a[href]')) {
        if (el.hasAttribute('disabled') || el.getAttribute('aria-hidden') === 'true') continue;
        const rect = el.getBoundingClientRect();
        if (rect.width === 0 || rect.height === 0) continue;
        if (rect.width < minPx - tolerance || rect.height < minPx - tolerance) {
          found.push({
            label: (el.getAttribute('aria-label') || el.textContent || el.tagName).trim(),
            width: Math.round(rect.width * 10) / 10,
            height: Math.round(rect.height * 10) / 10,
          });
        }
      }
      return found;
    },
    { minPx: MIN_TOUCH_TARGET_PX, tolerance: TOUCH_TARGET_TOLERANCE_PX },
  );
  expect(violations, `Small touch targets in AskCompanionCard: ${JSON.stringify(violations)}`).toEqual(
    [],
  );
}

test.describe('Actionable Ask Mobility Companion UI', () => {
  test('renders actionable companion panels for an unverified external-only place and passes WCAG 2.2 AA', async ({
    page,
  }) => {
    test.setTimeout(60_000);
    await page.route('**/api/ask-fallback', async (route) => {
      await route.fulfill({
        status: 200,
        contentType: 'application/json',
        body: JSON.stringify({
          transcript: 'I want to visit Magarpatta Dawakhana in a wheelchair',
          answerText:
            'I found Magarpatta Dawakhana, but no verified entrance audit is available yet for a manual wheelchair route. External source Google Places lists available: wheelchair entrance. I cannot confirm that the entrance-to-drop-off route is step-free until we have verified evidence.',
          audioBase64: '',
          citedPlaceId: 'ChIJ_magarpatta_dawakhana',
          companion: {
            intent: 'travel_planning',
            dataCoverage: 'external_only',
            effectiveProfilePreset: 'manual_wheelchair',
            detectedDestinationQuery: 'Magarpatta Dawakhana',
            place: {
              placeId: 'ChIJ_magarpatta_dawakhana',
              name: 'Magarpatta Dawakhana',
              formattedAddress: 'Magarpatta Road, Hadapsar, Pune',
              location: { lat: 18.515, lng: 73.927 },
              category: 'Medical Clinic',
              googleAccessibilityOptions: { wheelchairAccessibleEntrance: true },
              updatedAt: '2026-12-20T03:00:00.000Z',
            },
            overallVerdict: {
              status: 'unknown',
              oneLineReason: 'No verified entrance audit available yet.',
              decidingFindings: [],
              isStale: false,
              daysSinceChecked: null,
              checkedAt: null,
            },
            bestEntranceId: null,
            entrances: [],
            possiblePoints: [
              {
                id: 'pt_google_ent_1',
                label: 'Possible Entrance 1 (Google Places)',
                kind: 'google_entrance',
                location: { lat: 18.5151, lng: 73.9271 },
                verified: false,
                note: 'Google Places entrance pin — steps, ramp slope, and door width are not verified.',
                sourceType: 'google_places',
              },
              {
                id: 'pt_google_nav_1',
                label: 'Possible Drop-off 1 (Google Places)',
                kind: 'google_dropoff',
                location: { lat: 18.5152, lng: 73.9272 },
                verified: false,
                note: 'Google Places vehicle navigation point — kerb height and path to the door are not verified.',
                sourceType: 'google_places',
              },
            ],
            knownFacts: [
              'External source (Google Places): lists a wheelchair-accessible entrance (unverified route).',
              '1 possible entrance pin(s) from Google Places (unverified).',
            ],
            unknownItems: [
              'No verified manual wheelchair route from vehicle drop-off to the entrance door.',
              'Steps, kerb height, ramp slope, and doorway clear width are unverified.',
            ],
            safetyDisclaimer:
              'Cannot confirm the entrance route is step-free or safe without verified video evidence. External Google Places badges and missing Pulse reports do not prove the full route is accessible.',
            facilityQuestions: [
              {
                id: 'q_step_free',
                question: 'Which gate has a step-free entrance or working ramp right now?',
                reason: 'Confirms a usable entry before your cab arrives.',
              },
              {
                id: 'q_door_width',
                question: 'Is the entrance doorway wide enough (around 85 cm or more) and unobstructed?',
                reason: 'Avoids getting stuck at a narrow frame or blocked ramp.',
              },
            ],
            driverBrief: {
              en: 'Please take me to Magarpatta Dawakhana (Magarpatta Road, Hadapsar, Pune). Ask security which gate is step-free / ramped before stopping.',
              hi: 'कृपया मुझे Magarpatta Dawakhana ले चलें। रुकने से पहले सुरक्षा गार्ड से बिना सीढ़ी वाले गेट के बारे में पूछें।',
              mr: 'कृपया मला Magarpatta Dawakhana येथे न्या. थांबण्यापूर्वी सुरक्षारक्षकाला रॅम्प असलेल्या गेटबद्दल विचारा.',
              pinProvenance: 'google_places_unverified',
              directionsUrl: 'https://www.google.com/maps/dir/?api=1&destination=18.5152,73.9272',
              targetPoint: { lat: 18.5152, lng: 73.9272 },
            },
            latestInfo: {
              hasVerifiedAudit: false,
              hasRecentPulse: false,
              primarySourceType: 'google_places',
              headline: 'No verified entrance audit is available yet.',
              safetyNotice: 'The entrance-to-drop-off route has not been independently verified.',
              freshnessSummary: 'No recent updates',
              items: [
                {
                  id: 'google_ChIJ_magarpatta_dawakhana',
                  sourceType: 'google_places',
                  sourceName: 'Google Places API (New)',
                  summary: 'Google Places lists a wheelchair-accessible entrance.',
                  retrievedAt: '2026-12-20T03:00:00.000Z',
                  confidence: 'low',
                  verificationStatus: 'external_unverified',
                  freshnessLabel: 'retrieved_now',
                },
              ],
              retrievedAt: '2026-12-20T03:00:00.000Z',
            },
            suggestedActions: [
              { id: 'show_map', label: 'Possible Entrances & Map', emphasis: 'primary' },
              { id: 'driver_handoff', label: 'Driver Instructions', emphasis: 'primary' },
              { id: 'facility_questions', label: 'Questions to Ask', emphasis: 'primary' },
              { id: 'latest_info', label: 'Latest Info & Sources', emphasis: 'secondary' },
              { id: 'report_pulse', label: 'Report Live Condition', emphasis: 'secondary' },
              { id: 'contribute_video', label: 'Contribute route video (optional)', emphasis: 'optional' },
            ],
          },
        }),
      });
    });

    let postedPulseBody: unknown = null;
    await page.route('**/api/places/ChIJ_magarpatta_dawakhana/pulses', async (route) => {
      postedPulseBody = route.request().postDataJSON();
      await route.fulfill({
        status: 201,
        contentType: 'application/json',
        body: JSON.stringify({
          entranceId: 'ent_main_ChIJ_magarpatta_dawakhana',
          pulse: { pulseId: 'pulse_test_1', status: 'clear' },
          livePulse: {
            activeCount: 1,
            consensusStatus: 'clear',
            counts: { clear: 1, blocked_temporarily: 0, hazard_new: 0, lift_out: 0 },
          },
        }),
      });
    });

    await page.setViewportSize({ width: 1440, height: 900 });
    await page.evaluate(() => undefined).catch(() => undefined);
    await page.goto('/');
    await page.evaluate(() => localStorage.setItem('accesspulse_tour_seen_v1', 'true'));
    await page.goto('/');

    const input = page.locator('#ask-input-home');
    await input.fill('I want to visit Magarpatta Dawakhana in a wheelchair');
    await input.press('Enter');

    const card = page.getByTestId('ask-companion-card');
    await expect(card).toBeVisible();
    await expect(page.getByTestId('companion-coverage-badge')).toContainText(
      /No verified entrance audit available|External info only/i,
    );
    await expect(page.getByTestId('companion-safety-disclaimer')).toContainText(/Cannot confirm/i);
    await expect(card).toContainText(/Contribute a 60s route video \(optional\)/i);

    await assertCardTouchTargets(page);

    // Open Possible Entrances & Map
    await page.getByTestId('companion-action-map').click();
    await expect(page.getByTestId('companion-panel-map')).toBeVisible();

    // Open Driver Instructions & switch language to Marathi
    await page.getByTestId('companion-action-driver').click();
    await expect(page.getByTestId('companion-panel-driver')).toBeVisible();
    await page.getByTestId('companion-panel-driver').getByRole('button', { name: 'मराठी' }).click();
    await expect(page.getByTestId('companion-panel-driver')).toContainText('सुरक्षारक्षकाला');

    // Open Questions to Ask
    await page.getByTestId('companion-action-questions').click();
    await expect(page.getByTestId('companion-panel-questions')).toBeVisible();
    await expect(page.getByTestId('companion-panel-questions')).toContainText(/step-free entrance/i);

    // Open Sources & Freshness
    await page.getByTestId('companion-action-latest').click();
    await expect(page.getByTestId('companion-panel-latest')).toBeVisible();
    await expect(page.getByTestId('latest-available-info-card')).toContainText(/Google Places/i);

    // Open Report Condition and submit real Pulse check-in without sign-in
    await page.getByTestId('companion-action-pulse').click();
    await expect(page.getByTestId('companion-panel-pulse')).toBeVisible();
    await page.getByTestId('companion-submit-pulse-btn').click();
    await expect.poll(() => postedPulseBody).not.toBeNull();
    await expect(page.getByTestId('companion-panel-pulse')).toContainText(/live 6-hour status shared/i);

    // Check WCAG 2.2 AA axe-core + overflow on desktop & mobile
    for (const vp of [
      { name: 'desktop', width: 1440, height: 900 },
      { name: 'mobile', width: 390, height: 844 },
    ]) {
      await page.setViewportSize({ width: vp.width, height: vp.height });
      await assertCardTouchTargets(page);
      const overflow = await page.evaluate(
        () => document.documentElement.scrollWidth - window.innerWidth,
      );
      expect(overflow, `${vp.name} horizontal overflow`).toBeLessThanOrEqual(1);

      const axe = await new AxeBuilder({ page }).withTags(WCAG_TAGS).analyze();
      const serious = axe.violations.filter(
        (v) => v.impact === 'serious' || v.impact === 'critical',
      );
      expect(
        serious,
        `${vp.name} AskCompanionCard axe violations: ${JSON.stringify(serious.map((v) => v.id))}`,
      ).toEqual([]);
    }
  });
});
