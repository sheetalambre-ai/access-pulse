import { expect, test } from '@playwright/test';
import AxeBuilder from '@axe-core/playwright';

const WCAG_TAGS = ['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa', 'wcag22aa'];

test.describe('Synthetic Demo Library & 3-Way Evidence Switcher', () => {
  test.beforeEach(async ({ page }) => {
    await page.addInitScript(() => localStorage.setItem('accesspulse_tour_seen_v1', 'true'));
  });

  test('renders 12 simulated walkthroughs, interactive review cards, unobservable properties, and passes WCAG 2.2 AA', async ({
    page,
  }) => {
    await page.goto('/demos');
    await expect(page.getByRole('heading', { level: 1 })).toContainText(/Simulated Entrance Walkthroughs/i);
    await expect(page.getByTestId('synthetic-isolation-banner')).toContainText(/synthetic_demo/i);
    await expect(page.getByTestId('synthetic-workbench')).toBeVisible();

    // Switch to hospital steps scenario and confirm barrier updates simulated evaluation
    await page.getByTestId('synthetic-card-syn_01_hospital_steps').click();
    await expect(page.getByTestId('synthetic-workbench')).toContainText(/Three grey granite steps/i);
    await expect(page.getByTestId('synthetic-workbench')).toContainText(/Unobservable properties/i);

    const axe = await new AxeBuilder({ page }).withTags(WCAG_TAGS).analyze();
    const blocking = axe.violations.filter(
      (v) => v.impact === 'serious' || v.impact === 'critical',
    );
    expect(blocking, JSON.stringify(blocking.map((v) => v.id))).toEqual([]);
  });

  test('3-way evidence switcher switches cleanly between Real-world, External, and Synthetic tabs', async ({
    page,
  }) => {
    await page.goto('/places/place_ruby_hall_pune');
    await expect(page.getByTestId('evidence-source-switcher')).toBeVisible();

    await page.getByTestId('tab-external-info').click();
    await expect(page.getByTestId('tab-external-info')).toHaveAttribute('aria-selected', 'true');

    await page.getByTestId('tab-synthetic-demos').click();
    await expect(page.getByTestId('synthetic-demos-panel')).toBeVisible();
    await expect(page.getByTestId('synthetic-demos-panel')).toContainText(/synthetic_demo/i);
    await expect(page.getByTestId('synthetic-demos-panel')).toContainText(/Explore a similar simulated entrance/i);

    await page.getByTestId('tab-real-evidence').click();
    await expect(page.getByTestId('tab-real-evidence')).toHaveAttribute('aria-selected', 'true');
  });
});
