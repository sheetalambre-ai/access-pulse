import { expect, test } from '@playwright/test';

test.describe('AccessPulse Core E2E Demo Flows (390x844)', () => {
  test('1. Home Ask loads seeded Pune places and search filters cleanly to Ruby Hall Clinic', async ({
    page,
  }) => {
    await page.goto('/');

    const rubyLink = page.getByRole('link', { name: /Ruby Hall Clinic/i });
    const pmcLink = page.getByRole('link', { name: /Pune Municipal Corporation/i });
    const metroLink = page.getByRole('link', { name: /Shivajinagar Metro Station/i });

    await expect(rubyLink).toBeVisible();
    await expect(pmcLink).toBeVisible();
    await expect(metroLink).toBeVisible();

    const searchBox = page.getByRole('searchbox');
    await searchBox.fill('Ruby Hall');

    await expect(rubyLink).toBeVisible();
    await expect(pmcLink).toBeHidden();
    await expect(metroLink).toBeHidden();
  });

  test('2. Place Detail shows Google Maps baseline and Manual wheelchair entrance verdicts', async ({
    page,
  }) => {
    await page.goto('/places/place_ruby_hall_pune');

    await expect(page.getByRole('heading', { name: /Ruby Hall Clinic/i })).toBeVisible();

    // Google Maps baseline comparison
    await expect(page.getByText(/Google Maps says/i)).toBeVisible();
    await expect(page.getByText('Wheelchair-accessible entrance', { exact: true })).toBeVisible();

    // Deterministic verdicts for default Manual wheelchair profile
    const mainGateRegion = page.getByRole('region', { name: /Main Gate/i });
    await expect(mainGateRegion).toBeVisible();
    await expect(mainGateRegion).toContainText(/Not usable/i);
    await expect(mainGateRegion.locator('svg').first()).toBeVisible();

    const gate2Region = page.getByRole('region', { name: /Gate 2/i });
    await expect(gate2Region).toBeVisible();
    await expect(gate2Region).toContainText(/Usable with help/i);
    await expect(gate2Region.locator('svg').first()).toBeVisible();
  });

  test('3. Switching profile to Low vision dynamically updates verdicts and surfaces no_tactile', async ({
    page,
  }) => {
    await page.goto('/places/place_ruby_hall_pune');

    const mainGateRegion = page.getByRole('region', { name: /Main Gate/i });
    await expect(mainGateRegion).toContainText(/Not usable/i);

    const switcher = page.getByRole('region', { name: /try another profile|switch mobility profile/i });
    const lowVisionBtn = switcher.getByRole('button', { name: /Low vision/i });
    await expect(lowVisionBtn).toBeVisible();
    await lowVisionBtn.click();

    await expect(lowVisionBtn).toHaveAttribute('aria-pressed', 'true');

    // Main Gate flips from Not usable -> Usable with help for Low vision
    await expect(mainGateRegion).toContainText(/Usable with help/i);

    // Note: in fixtures/places.json, no_tactile (fnd_ruby_east_1) belongs to Gate 2 (ent_ruby_east)
    const gate2Region = page.getByRole('region', { name: /Gate 2/i });
    await expect(gate2Region).toBeVisible();
    await expect(gate2Region).toContainText(/tactile/i);

    // Live region announces the updated verdict (scope to AccessPulse's announcer, excluding Google Maps' internal live region)
    const politeLive = page.locator('[aria-live="polite"][aria-atomic="true"]').first();
    await expect(politeLive).toContainText(/Low vision/i);
  });

  test('4. Evidence view shows findings, timestamps, thumbnails, unclear list, and selectable finding', async ({
    page,
  }) => {
    await page.goto('/evidence/ent_ruby_main');

    const findingsSection = page.locator('section').filter({
      has: page.getByRole('heading', { name: /Findings/i }),
    });
    await expect(findingsSection).toBeVisible();

    // Timestamps (MM:SS) visible inside findings
    await expect(findingsSection.getByText(/\b\d{2}:\d{2}\b/).first()).toBeVisible();

    // Evidence thumbnails load cleanly with descriptive alt text
    const thumbs = findingsSection.locator('img');
    const thumbCount = await thumbs.count();
    expect(thumbCount, 'Expected at least one evidence frame thumbnail on /evidence/ent_ruby_main').toBeGreaterThan(0);

    for (let i = 0; i < thumbCount; i += 1) {
      const img = thumbs.nth(i);
      const alt = (await img.getAttribute('alt')) ?? '';
      expect(alt.trim().length, `Thumbnail ${i} missing alt text`).toBeGreaterThan(0);
      const loaded = await img.evaluate((node) => {
        const el = node as HTMLImageElement;
        return el.complete && el.naturalWidth > 0;
      });
      expect(loaded, `Thumbnail ${i} failed to load on /evidence/ent_ruby_main`).toBe(true);
    }

    // "What the video did not show" honest uncertainty section
    const unclearHeading = page.getByRole('heading', { name: /What the video did not show/i });
    await expect(unclearHeading).toBeVisible();
    const unclearSection = page.locator('section').filter({ has: unclearHeading });
    expect(await unclearSection.locator('li').count()).toBeGreaterThan(0);

    // Clicking a finding updates active state or aria-live announcement
    const findingButtons = findingsSection.getByRole('button');
    const buttonCount = await findingButtons.count();
    expect(
      buttonCount,
      'Expected interactive finding button(s) on /evidence/ent_ruby_main to allow selecting/seeking a barrier.',
    ).toBeGreaterThan(0);

    const firstFindingBtn = findingButtons.first();
    await firstFindingBtn.click();

    const isMarkedActive = await firstFindingBtn.evaluate((el) => {
      return (
        el.getAttribute('aria-pressed') === 'true' ||
        el.getAttribute('aria-current') !== null ||
        el.getAttribute('data-selected') === 'true' ||
        el.getAttribute('data-active') === 'true'
      );
    });
    const liveText = ((await page.locator('[aria-live="polite"]').textContent()) ?? '').trim();

    expect(
      isMarkedActive || liveText.length > 0,
      'Clicking a finding on /evidence/ent_ruby_main did not set an active state (aria-pressed/aria-current/data-selected) or update [aria-live="polite"].',
    ).toBe(true);
  });

  test('5. Institution Report renders HG 2021 clauses, P0-P2 fix-list, Print, Share, and Sugamya Bharat link', async ({
    page,
  }) => {
    await page.goto('/report/aud_ruby_main');

    await expect(page.getByRole('heading', { name: /Ruby Hall Clinic/i })).toBeVisible();
    await expect(page.getByRole('heading', { name: /Fix-List/i })).toBeVisible();

    // Harmonised Guidelines 2021 clauses & P0-P2 priority badges
    await expect(page.getByText(/HG 2021/i).first()).toBeVisible();
    await expect(page.getByText(/\bP[0-2]\b/).first()).toBeVisible();

    // Print button
    const printBtn = page.getByRole('button', { name: /print/i });
    await expect(printBtn).toBeVisible();
    await expect(printBtn).toBeEnabled();

    // Share button
    const shareBtn = page.getByRole('button', { name: /share/i });
    await expect(shareBtn).toBeVisible();
    await expect(shareBtn).toBeEnabled();

    // Sugamya Bharat external handoff link
    const sugamyaLink = page.getByRole('link', { name: /Sugamya Bharat/i });
    await expect(sugamyaLink).toBeVisible();
    const href = await sugamyaLink.getAttribute('href');
    expect(href ?? '', 'Sugamya Bharat link missing valid URL').toMatch(/^https?:\/\//);
    await expect(sugamyaLink).toHaveAttribute('target', '_blank');
    const rel = (await sugamyaLink.getAttribute('rel')) ?? '';
    expect(rel).toContain('noopener');
  });

  test('6. Onboarding language switch (hi / mr / en) updates <html lang> and visible copy', async ({
    page,
  }) => {
    await page.goto('/onboarding');

    const html = page.locator('html');
    await expect(html).toHaveAttribute('lang', 'en');
    await expect(page.getByRole('heading', { name: /Choose your language/i })).toBeVisible();

    // Switch to Hindi (hi)
    await page.getByRole('button', { name: /Hindi|हिन्दी/i }).click();
    await expect(html).toHaveAttribute('lang', 'hi');
    await expect(page.getByRole('heading', { name: /अपनी भाषा चुनें/i })).toBeVisible();

    // Switch to Marathi (mr)
    await page.getByRole('button', { name: /Marathi|मराठी/i }).click();
    await expect(html).toHaveAttribute('lang', 'mr');
    await expect(page.getByRole('heading', { name: /तुमची भाषा निवडा/i })).toBeVisible();

    // Switch back to English (en)
    await page.getByRole('button', { name: /English/i }).click();
    await expect(html).toHaveAttribute('lang', 'en');
    await expect(page.getByRole('heading', { name: /Choose your language/i })).toBeVisible();
  });

  test('7. Capture page renders 4-step checklist, privacy notice, and video upload fallback cleanly', async ({
    page,
  }) => {
    const pageErrors: string[] = [];
    page.on('pageerror', (err) => pageErrors.push(err.message));

    await page.goto('/capture');

    await expect(page.getByRole('heading', { level: 1 })).toBeVisible();

    // Guided 4-step checklist
    const checklistItems = page.locator('main ol li');
    await expect(checklistItems).toHaveCount(4);

    // Privacy notice / disclosure
    await expect(
      page.locator('main').getByText(/privacy|consent|blur|discard|deleted|personal data/i).first(),
    ).toBeVisible();

    // Video upload fallback works without physical camera/mic in headless browser
    const videoFileInput = page.locator('main input[type="file"]');
    await expect(videoFileInput.first()).toBeAttached();
    const acceptAttr = (await videoFileInput.first().getAttribute('accept')) ?? '';
    expect(acceptAttr).toMatch(/video/i);

    expect(
      pageErrors,
      `Uncaught pageerror(s) on /capture: ${pageErrors.join(' | ')}`,
    ).toEqual([]);
  });

  test('8. Contributor sign-in protects capture submission and blocks anonymous barrier rejection', async ({
    page,
    request,
  }) => {
    // Anonymous API attempt to reject a published barrier is blocked with 401
    const anonRes = await request.post('/api/findings/fnd_ruby_main_2/review', {
      data: { verdict: 'rejected' },
    });
    expect(anonRes.status()).toBe(401);

    // Navigate to /capture: Submit is disabled until signed in & privacy accepted
    await page.goto('/capture');
    const submitBtn = page.getByRole('button', { name: /Submit for AI review/i });
    await expect(submitBtn).toBeDisabled();

    // Open contributor sign-in dialog and create an account
    await page.getByRole('main').getByRole('button', { name: /^Sign in$/i }).click();
    const dialog = page.getByRole('dialog');
    await expect(dialog).toBeVisible();

    await dialog.getByRole('button', { name: /Create account/i }).click();
    await dialog.getByLabel(/Your name/i).fill('Meera Joshi');
    await dialog.getByLabel(/Email address/i).fill(`meera.${Date.now()}@example.com`);
    await dialog.getByLabel(/Password/i).fill('SafePass12345!');
    await dialog.getByRole('button', { name: /Create contributor account/i }).click();

    await expect(dialog).toBeHidden();

    // Check privacy confirmation -> Submit button becomes enabled for signed-in contributor
    await page.getByText(/I confirm this video shows a public entrance route/i).click();
    await expect(submitBtn).toBeEnabled();
  });
});
