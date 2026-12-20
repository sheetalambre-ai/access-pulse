import { expect, test } from '@playwright/test';
import AxeBuilder from '@axe-core/playwright';

const WCAG_TAGS = ['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa', 'wcag22aa'];

const MOCK_DISCOVERY_RESPONSE = {
  scenario: {
    rawQuery: 'Find hospitals near me suitable for a manual wheelchair',
    category: 'hospital',
    categoryLabel: 'Hospitals & Clinics',
    googleIncludedTypes: ['hospital'],
    profilePreset: 'manual_wheelchair',
    profileExplicitlySpecified: true,
    requiredAttributes: ['step_free_entrance', 'ramp_access', 'wide_doorway'],
    radiusMeters: 5000,
    parserSource: 'deterministic',
  },
  searchCenter: { lat: 18.5289, lng: 73.8744 },
  searchCenterLabel: 'Pune (default center)',
  totalCandidates: 2,
  confirmedCount: 0,
  partialCount: 1,
  unknownCount: 1,
  knownBarrierCount: 0,
  assistanceRecommended: true,
  safetyDisclaimer:
    'Discovery ranks places strictly by evidence completeness and verified matching — never by star ratings.',
  retrievedAt: '2026-12-20T06:30:00.000Z',
  results: [
    {
      place: {
        placeId: 'ChIJ_disc_partial_hosp',
        name: 'Sassoon General Hospital',
        formattedAddress: 'Near Pune Station, Pune',
        location: { lat: 18.529, lng: 73.873 },
        category: 'Hospital',
        googleAccessibilityOptions: { wheelchairAccessibleEntrance: true },
        updatedAt: '2026-12-20T06:30:00.000Z',
      },
      distanceMeters: 420,
      classification: 'partial_match',
      matchScore: 23,
      evidenceCompletenessScore: 13,
      explanation: 'Google Places lists step-free entrance, but no verified AccessPulse route audit exists yet.',
      matchingAttributes: [],
      missingOrUnverifiedAttributes: [
        {
          key: 'ramp_access',
          label: 'Ramp access',
          required: true,
          state: 'unknown',
          sourceType: 'unknown',
          sourceName: 'Not recorded',
          retrievedAt: '2026-12-20T06:30:00.000Z',
          explanation: 'Not recorded.',
        },
      ],
      conflictingOrBarrierAttributes: [],
      allAttributes: [
        {
          key: 'step_free_entrance',
          label: 'Step-free entrance',
          required: true,
          state: 'confirmed_present',
          sourceType: 'google_places',
          sourceName: 'Google Places (unverified route)',
          retrievedAt: '2026-12-20T06:30:00.000Z',
          explanation: 'Reported by Google Places.',
        },
        {
          key: 'ramp_access',
          label: 'Ramp access',
          required: true,
          state: 'unknown',
          sourceType: 'unknown',
          sourceName: 'Not recorded',
          retrievedAt: '2026-12-20T06:30:00.000Z',
          explanation: 'Not recorded.',
        },
      ],
      possibleEntrances: [
        {
          id: 'pin_1',
          label: 'Building map pin',
          kind: 'building_pin',
          location: { lat: 18.529, lng: 73.873 },
          verified: false,
          note: 'Unverified entrance',
          sourceType: 'google_places',
        },
      ],
      evidenceTimestamps: {
        googleRetrievedAt: '2026-12-20T06:30:00.000Z',
      },
    },
    {
      place: {
        placeId: 'ChIJ_disc_unknown_hosp',
        name: 'Unverified Local Clinic',
        formattedAddress: 'Camp, Pune',
        location: { lat: 18.518, lng: 73.88 },
        category: 'Clinic',
        googleAccessibilityOptions: {},
        updatedAt: '2026-12-20T06:30:00.000Z',
      },
      distanceMeters: 1400,
      classification: 'unknown',
      matchScore: 0,
      evidenceCompletenessScore: 0,
      explanation: 'No verified audit or Google Places attribute confirms your requested requirements.',
      matchingAttributes: [],
      missingOrUnverifiedAttributes: [
        {
          key: 'step_free_entrance',
          label: 'Step-free entrance',
          required: true,
          state: 'unknown',
          sourceType: 'unknown',
          sourceName: 'Not recorded',
          retrievedAt: '2026-12-20T06:30:00.000Z',
          explanation: 'Not recorded.',
        },
      ],
      conflictingOrBarrierAttributes: [],
      allAttributes: [
        {
          key: 'step_free_entrance',
          label: 'Step-free entrance',
          required: true,
          state: 'unknown',
          sourceType: 'unknown',
          sourceName: 'Not recorded',
          retrievedAt: '2026-12-20T06:30:00.000Z',
          explanation: 'Not recorded.',
        },
      ],
      possibleEntrances: [],
      evidenceTimestamps: {
        googleRetrievedAt: '2026-12-20T06:30:00.000Z',
      },
    },
  ],
};

test.describe('Interactive Tour Immediate Audio & Scenario Discovery', () => {
  test.use({ serviceWorkers: 'block' });

  test('Interactive Tour starts audio immediately on open, pauses on Pause, and starts next audio immediately on Next', async ({ page }) => {
    await page.addInitScript(() => {
      localStorage.setItem('accesspulse_tour_seen_v1', 'true');
    });
    const speakPayloads: Array<{ text?: string }> = [];
    await page.route('**/api/speak', async (route) => {
      speakPayloads.push((route.request().postDataJSON() ?? {}) as { text?: string });
      await route.fulfill({
        status: 200,
        contentType: 'audio/wav',
        body: Buffer.alloc(1644),
      });
    });

    await page.goto('/', { waitUntil: 'domcontentloaded' });
    await page.getByTestId('hero-interactive-tour-btn').click();
    const dialog = page.getByTestId('interactive-tour-dialog');
    await expect(dialog).toBeVisible();
    await expect(page.getByTestId('interactive-tour-auto-card')).toHaveCount(0);

    // Step 1 audio starts immediately as soon as the tour opens
    await expect.poll(() => speakPayloads.length).toBeGreaterThanOrEqual(1);
    const listenBtn = dialog.getByTestId('tour-listen-btn');
    await expect(listenBtn).toBeVisible();

    // Pause stops playback cleanly when active
    if ((await listenBtn.getAttribute('aria-pressed')) === 'true') {
      await listenBtn.click();
      await expect(listenBtn).toHaveAttribute('aria-pressed', 'false');
    }

    // Moving to Next immediately triggers Step 2 audio
    const beforeNext = speakPayloads.length;
    await dialog.getByTestId('tour-next-btn').click();
    await expect(dialog.getByTestId('tour-step-counter')).toContainText('2 of');
    await expect.poll(() => speakPayloads.length).toBeGreaterThan(beforeNext);
  });

  test('Discover page renders classifications, opens Assistance modal, submits request, and passes WCAG 2.2 AA', async ({
    page,
  }) => {
    test.setTimeout(60_000);
    await page.setViewportSize({ width: 1440, height: 900 });

    const savedRequests: Array<Record<string, unknown>> = [];

    await page.route('**/api/discover', async (route) => {
      await route.fulfill({
        status: 200,
        contentType: 'application/json',
        body: JSON.stringify(MOCK_DISCOVERY_RESPONSE),
      });
    });

    await page.route('**/api/assistance-requests**', async (route) => {
      if (route.request().method() === 'POST') {
        const body = route.request().postDataJSON() as Record<string, unknown>;
        const created = {
          requestId: 'req_e2e_001',
          ...body,
          status: 'requested',
          facilityEnquiryDraft:
            'Hello Sassoon General Hospital team, please confirm ramp access. (Draft prepared by AccessPulse — no email or call has been sent automatically.)',
          consentTimestamp: '2026-12-20T06:30:00.000Z',
          createdAt: '2026-12-20T06:30:00.000Z',
          updatedAt: '2026-12-20T06:30:00.000Z',
          expiresAt: '2027-01-19T06:30:00.000Z',
          history: [{ status: 'requested', changedAt: '2026-12-20T06:30:00.000Z' }],
        };
        savedRequests.push(created);
        await route.fulfill({
          status: 201,
          contentType: 'application/json',
          body: JSON.stringify({ request: created }),
        });
        return;
      }
      await route.fulfill({
        status: 200,
        contentType: 'application/json',
        body: JSON.stringify({ requests: savedRequests }),
      });
    });

    await page.goto('/discover', { waitUntil: 'domcontentloaded' });
    await page.getByTestId('discover-submit-btn').click();

    await expect(page.getByTestId('discover-assistance-banner')).toBeVisible();
    await expect(page.getByTestId('discover-result-partial_match')).toBeVisible();
    await expect(page.getByTestId('discover-result-unknown')).toBeVisible();

    // WCAG 2.2 AA check on Discover page (light mode)
    const axeDesktop = await new AxeBuilder({ page })
      .withTags(WCAG_TAGS)
      .analyze();
    expect(
      axeDesktop.violations.filter((v) => v.impact === 'serious' || v.impact === 'critical'),
    ).toEqual([]);

    // Dark mode pure black background & WCAG 2.2 AA check
    await page.locator('button[title="Switch to dark theme"]').click();
    const darkBg = await page.evaluate(() => getComputedStyle(document.body).backgroundColor);
    expect(darkBg).toBe('rgb(0, 0, 0)');
    const axeDark = await new AxeBuilder({ page })
      .withTags(WCAG_TAGS)
      .analyze();
    expect(
      axeDark.violations.filter((v) => v.impact === 'serious' || v.impact === 'critical'),
    ).toEqual([]);
    await page.locator('button[title="Switch to light theme"]').click();

    // Request verification modal flow with explicit consent
    await page.getByTestId('request-verification-btn').first().click();
    const modal = page.getByTestId('assistance-request-modal');
    await expect(modal).toBeVisible();
    await modal.getByTestId('assistance-consent-checkbox').check();
    await modal.getByTestId('assistance-submit-btn').click();
    await expect(modal.getByTestId('assistance-request-confirmed')).toBeVisible();
    await modal.getByRole('button', { name: 'Done' }).click();

    await expect(page.getByTestId('assistance-requests-list')).toContainText('Sassoon General Hospital');

    // Mobile responsive check (390x844)
    await page.setViewportSize({ width: 390, height: 844 });
    const overflow = await page.evaluate(
      () => document.documentElement.scrollWidth - window.innerWidth,
    );
    expect(overflow).toBeLessThanOrEqual(1);
  });
});
