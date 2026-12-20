import { expect, test } from '@playwright/test';

test.describe('Sprint 4 PWA, Code Splitting & Public Config Gates', () => {
  test('1. Service worker, manifest, and /api/public-config respond cleanly without leaking secrets', async ({
    request,
  }) => {
    const swRes = await request.get('/sw.js');
    expect(swRes.status()).toBe(200);
    expect(swRes.headers()['content-type'] ?? '').toMatch(/javascript/i);
    const swBody = await swRes.text();
    expect(swBody).toContain('accesspulse-shell-v4');

    const manifestRes = await request.get('/manifest.webmanifest');
    expect(manifestRes.status()).toBe(200);
    const manifest = (await manifestRes.json()) as { name?: string; icons?: unknown[] };
    expect(manifest.name).toBe('AccessPulse');
    expect(Array.isArray(manifest.icons) && manifest.icons.length > 0).toBe(true);

    const cfgRes = await request.get('/api/public-config');
    expect(cfgRes.status()).toBe(200);
    const cfg = (await cfgRes.json()) as Record<string, unknown>;
    expect(typeof cfg.googleMapsJsKey).toBe('string');
    expect(cfg.GEMINI_API_KEY).toBeUndefined();
    expect(cfg.AUTH_SECRET).toBeUndefined();
    expect(cfg.GOOGLE_MAPS_API_KEY).toBeUndefined();
  });

  test('2. Lazy-loaded routes navigate cleanly with zero chunk failures or page errors', async ({
    page,
  }) => {
    const pageErrors: string[] = [];
    const failedChunks: string[] = [];
    page.on('pageerror', (err) => pageErrors.push(err.message));
    page.on('response', (res) => {
      if (res.url().includes('/assets/') && res.url().endsWith('.js') && res.status() >= 400) {
        failedChunks.push(`${res.status()} ${res.url()}`);
      }
    });

    const paths = [
      '/',
      '/places/place_ruby_hall_pune',
      '/evidence/ent_ruby_east',
      '/report/aud_ruby_main',
      '/capture',
      '/onboarding',
    ];

    for (const p of paths) {
      await page.goto(p);
      await expect(page.locator('main#main-content h1').first()).toBeVisible({ timeout: 10_000 });
    }

    expect(failedChunks).toEqual([]);
    expect(pageErrors).toEqual([]);
  });

  test('3. Offline banner appears when offline and clears when back online', async ({
    page,
    context,
  }) => {
    const pageErrors: string[] = [];
    page.on('pageerror', (err) => pageErrors.push(err.message));

    await page.goto('/');
    await expect(page.locator('main#main-content h1').first()).toBeVisible();

    const banner = page.getByTestId('offline-status-banner');
    await expect(banner).toBeHidden();

    await context.setOffline(true);
    await expect(banner).toBeVisible();
    await expect(banner).toContainText(/offline/i);

    await context.setOffline(false);
    await expect(banner).toBeHidden();

    expect(pageErrors).toEqual([]);
  });
});
