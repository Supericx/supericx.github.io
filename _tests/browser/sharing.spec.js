import { test, expect, article, holdRequest } from './fixtures.js';

test.describe('without scripts', () => {
    test.use({ javaScriptEnabled: false });

    test('email shares just the canonical post', async ({ page }) => {
        await page.goto(article + '?scene=night#main-content');
        const link = page.locator('.share-fallback');
        await expect(link).toBeVisible();
        const email = new URL(await link.getAttribute('href'));
        expect(email.protocol).toBe('mailto:');
        expect(email.searchParams.get('subject')).toBe(await page.locator('article h1').textContent());
        expect(email.searchParams.get('body')).toBe(await page.locator('link[rel=canonical]').getAttribute('href'));
        await expect(page.locator('.share-button:visible, .share-dialog:visible')).toHaveCount(0);
    });
});

test('keyboard, email and clipboard share the same Chinese note after navigation', async ({ page }) => {
    await page.goto('/notes/');
    await page.locator('.journal__date[href*="2026-12-17-"]').click();
    await expect(page.locator('.share-button')).toBeVisible();
    // Simulate one successful copy followed by a denial. Never use the system clipboard.
    await page.evaluate(() => {
        Object.defineProperty(navigator, 'clipboard', { value: {
            async writeText(text) {
                if (window.copied) throw new DOMException('Denied', 'NotAllowedError');
                window.copied = text;
            }
        } });
    });
    await page.locator('.share-button').press('Enter');
    await expect(page.locator('.share-fallback')).toBeHidden();
    const canonical = await page.locator('link[rel=canonical]').getAttribute('href');
    expect(decodeURIComponent(new URL(canonical).pathname)).toMatch(/\p{Script=Han}/u);
    const email = new URL(await page.locator('[data-email]').getAttribute('href'));
    expect(email.searchParams.get('body')).toBe(canonical);
    expect(email.searchParams.get('subject')).toContain(await page.locator('.note__date time').textContent());
    const copy = page.locator('[data-copy]');
    await expect(copy).toBeFocused();
    expect(await copy.evaluate(button => {
        const style = getComputedStyle(button);
        return style.outlineStyle !== 'none' && style.outlineColor !== getComputedStyle(button.closest('dialog')).backgroundColor;
    })).toBe(true);
    await page.keyboard.press('Enter');
    expect(await page.evaluate(() => window.copied)).toBe(canonical);

    await page.keyboard.press('Enter');
    const input = page.locator('.share-dialog input');
    await expect(input).toBeFocused();
    expect(await input.evaluate(el => el.value.slice(el.selectionStart, el.selectionEnd))).toBe(canonical);
    await page.keyboard.press('Escape');
    await expect(page.locator('.share-button')).toBeFocused();
});

test('Share opened during a slow Back closes when the archive arrives', async ({ page }) => {
    await page.goto('/posts/');
    await page.locator('.toc__row[href="' + article + '"]').click();
    await expect(page.locator('.sheet--post')).toBeVisible();

    const pending = await holdRequest(page, '**/posts/', () => page.goBack());
    await page.locator('.share-button').click();
    await expect(page.locator('.share-dialog')).toBeVisible();
    await pending.continue();
    await expect(page.locator('.sheet--posts')).toBeVisible();
    await expect(page.locator('.share-dialog')).toBeHidden();
});

test.describe('native sharing', () => {
    test.use({ hasTouch: true, isMobile: true });

    test.beforeEach(async ({ page }) => {
        await page.goto(article);
        await page.evaluate(() => {
            Object.defineProperty(navigator, 'canShare', { value: () => true });
            Object.defineProperty(navigator, 'share', { value: data => {
                window.shared = data;
                return new Promise((resolve, reject) => {
                    window.failShare = name => reject(new DOMException('Unavailable', name));
                });
            } });
        });
    });

    test('cancellation closes the sheet and a denial offers another way to share', async ({ page }) => {
        const share = page.locator('.share-button');
        const canonical = await page.locator('link[rel=canonical]').getAttribute('href');
        await share.tap();
        await expect.poll(() => page.evaluate(() => window.shared?.url)).toBe(canonical);
        await page.evaluate(() => window.failShare('AbortError'));
        await expect(page.locator('.share-dialog')).toBeHidden();
        await share.tap();
        await page.evaluate(() => window.failShare('NotAllowedError'));
        await expect(page.locator('.share-dialog')).toBeVisible();
        await expect(page.locator('[data-native]')).toBeHidden();
        await expect(page.locator('.share-dialog input')).toHaveValue(canonical);
    });

    test('a delayed failure cannot open Share over the next article', async ({ page }) => {
        await page.locator('.share-button').tap();
        await page.waitForFunction(() => Boolean(window.failShare));
        await page.locator('.post-nav a').first().tap();
        await page.waitForURL(url => url.pathname !== article);
        await page.evaluate(() => window.failShare('NotAllowedError'));
        await expect(page.locator('.share-dialog')).toBeHidden();
    });

    test('Back within the same article cancels a pending native fallback', async ({ page }) => {
        await page.emulateMedia({ reducedMotion: 'reduce' });
        await page.evaluate(() => scrollTo(0, 640));
        await page.locator('.bookmark a').tap();
        await expect(page).toHaveURL(article + '#top');
        await page.locator('.share-button').tap();
        await page.waitForFunction(() => Boolean(window.failShare));
        await page.goBack();
        await expect(page).toHaveURL(article);
        await page.evaluate(() => window.failShare('NotAllowedError'));
        await expect(page.locator('.share-dialog')).toBeHidden();
        await expect.poll(() => page.evaluate(() => scrollY)).toBe(640);
    });
});
