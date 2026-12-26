import { test, expect, holdRequest, tabToNextControl } from './fixtures.js';

const posts = '/posts/?scene=night&weather=clear';

test('the header marks the current section through navigation and history', async ({ page }) => {
    await page.goto(posts);
    const current = page.locator('header nav a[aria-current]');
    await expect(current).toHaveAttribute('href', '/posts/');
    await page.locator('header [href="/notes/"]').click();
    await expect(current).toHaveAttribute('href', '/notes/');
    await page.goBack();
    await expect(current).toHaveAttribute('href', '/posts/');

    await page.locator('header [href="/projects/"]').click();
    await page.locator('.project-links a').first().click();
    await expect(page.locator('.sheet--project-page')).toBeVisible();
    await expect(current).toHaveAttribute('href', '/projects/');
    await page.setViewportSize({ width: 390, height: 780 });
    await expect(page.locator('.menu-button')).toHaveText('Projects');
});

test.describe('phone menu', () => {
    test.use({ viewport: { width: 390, height: 820 }, hasTouch: true, isMobile: true });

    test('updates the section, dismisses, and survives a change to desktop width', async ({ page }) => {
        await page.goto(posts);
        const trigger = page.locator('.menu-button');
        await expect(trigger).toHaveText('Posts');
        await trigger.tap();
        await page.locator('#site-links:popover-open a[href="/notes/"]').tap();
        await expect(trigger).toHaveText('Notes');
        await expect(page.locator(':popover-open')).toHaveCount(0);
        await trigger.tap();
        await page.setViewportSize({ width: 960, height: 720 });
        await expect(trigger).toBeHidden();
        const links = await page.locator('#site-links').boundingBox();
        const bar = await page.locator('.header__bar').boundingBox();
        expect(links.y).toBeGreaterThanOrEqual(bar.y);
        expect(links.y + links.height).toBeLessThanOrEqual(bar.y + bar.height);
        expect(links.x).toBeGreaterThanOrEqual(bar.x);
        expect(links.x + links.width).toBeLessThanOrEqual(bar.x + bar.width);
    });
});

test('reduced motion stops panel animations and preserves keyboard access', async ({ page }) => {
    await page.setViewportSize({ width: 390, height: 820 });
    await page.emulateMedia({ reducedMotion: 'reduce' });
    await page.goto(posts);
    await page.locator('.scene-button').click();
    const day = page.locator('#scene-panel [data-scene="day"]');
    await day.click();
    await expect(day).toHaveAttribute('aria-pressed', 'true');
    expect(await page.locator('#scene-panel').evaluate(el => el.getAnimations().length)).toBe(0);
    await page.keyboard.press('Escape');
    await page.locator('.menu-button').press('Enter');
    await tabToNextControl(page);
    await expect(page.locator('#site-links a').first()).toBeFocused();
    await page.keyboard.press('Escape');
    await expect(page.locator('.menu-button')).toBeFocused();
});

test('scrolling the header into focus keeps the new menu open until the next scroll', async ({ page }) => {
    await page.setViewportSize({ width: 375, height: 420 });
    await page.emulateMedia({ forcedColors: 'active', reducedMotion: 'reduce' });
    await page.goto(posts);
    await page.evaluate(() => scrollTo(0, 200));
    await page.waitForFunction(() => scrollY > 100);
    // Focus and activation can both happen before the scroll event arrives.
    await page.locator('.menu-button').evaluate(button => {
        button.focus();
        button.click();
    });
    await page.evaluate(() => new Promise(resolve => {
        requestAnimationFrame(() => requestAnimationFrame(resolve));
    }));
    await expect(page.locator('#site-links:popover-open')).toBeVisible();
    await page.evaluate(() => scrollBy(0, 60));
    await expect(page.locator('#site-links')).toBeHidden();
});

test.describe('disabled scripts', () => {
    test.use({ javaScriptEnabled: false, viewport: { width: 320, height: 820 } });

    test('the phone links stay usable', async ({ page }) => {
        await page.goto(posts);
        await expect(page.locator('header nav a:visible')).toHaveCount(5);
        await expect(page.locator('header button:visible')).toHaveCount(0);
        expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
        await page.locator('header a[href="/notes/"]').click();
        await expect(page.locator('.sheet--notes')).toBeVisible();
    });
});

test('the phone menu works while the controls module is pending and after it fails', async ({ page }) => {
    await page.setViewportSize({ width: 320, height: 560 });
    const pending = await holdRequest(page, '**/js/controls.js*', () => page.goto(posts, { waitUntil: 'commit' }));
    await page.locator('.menu-button').click();
    await expect(page.locator('#site-links')).toBeInViewport({ ratio: 1 });
    await expect(page.locator('header nav a:visible')).toHaveCount(5);
    await pending.abort();
    await page.waitForLoadState();
    await expect(page.locator('.scene-button')).toBeHidden();
    await page.locator('header a[href="/notes/"]').click();
    await expect(page.locator('.sheet--notes')).toBeVisible();
    await expect(page.locator('.menu-button')).toHaveText('Notes');
});

test('the phone menu stays in place when the scene button appears', async ({ page }) => {
    await page.setViewportSize({ width: 375, height: 720 });
    const pending = await holdRequest(page, '**/js/controls.js*', () => page.goto(posts, { waitUntil: 'commit' }));
    const menu = page.locator('.menu-button');
    const rightEdge = () => menu.evaluate(button => button.getBoundingClientRect().right);
    await expect(menu).toBeVisible();
    const before = await rightEdge();
    await pending.continue();
    await expect(page.locator('.scene-button')).toBeVisible();
    expect(await rightEdge()).toBe(before);
});

test('Projects and beach settings fit on a narrow phone at double text size', async ({ page }) => {
    await page.setViewportSize({ width: 320, height: 480 });
    await page.emulateMedia({ reducedMotion: 'reduce' });
    await page.goto(posts);
    await page.locator('.menu-button').click();
    await page.locator('header [href="/projects/"]').click();
    await expect(page.locator('.sheet--projects')).toBeVisible();
    await page.addStyleTag({ content: 'html { font-size: 200% }' });
    await page.evaluate(() => document.fonts.ready);
    await expect(page.locator('.menu-button')).toHaveText('Projects');
    expect(await page.locator('.header__bar').evaluate(el => el.scrollWidth <= el.clientWidth)).toBe(true);
    for (const trigger of ['.menu-button', '.scene-button']) {
        await page.locator(trigger).click();
        const popup = page.locator(':popover-open');
        await expect(popup).toBeInViewport({ ratio: 1 });
        expect(await popup.evaluate(el => el.scrollWidth <= el.clientWidth)).toBe(true);
        if (trigger === '.scene-button') {
            const wrapped = await popup.locator('.scene-options button').evaluateAll(buttons => {
                const range = document.createRange();
                return buttons.filter(button => {
                    range.selectNodeContents(button.lastChild);
                    return range.getClientRects().length > 1;
                }).map(button => button.innerText);
            });
            expect(wrapped, 'each preset name should fit on one line').toEqual([]);
        }
        await page.keyboard.press('Escape');
    }
});

test('Zen keeps the page out of the tab order and returns to the scene button', async ({ page }) => {
    await page.setViewportSize({ width: 390, height: 820 });
    await page.emulateMedia({ reducedMotion: 'reduce' });
    await page.goto(posts);
    await page.locator('.scene-button').press('Enter');
    await page.locator('[data-zen]').press('Enter');
    await expect(page.locator('.zen-dock')).toBeFocused();
    await expect(page.locator('.wrapper')).toHaveJSProperty('inert', true);
    await tabToNextControl(page);
    await expect(page.locator('.zen-dock button:focus')).toBeVisible();
    await page.keyboard.press('Escape');
    await expect(page.locator('.scene-button')).toBeFocused();
    await expect(page.locator('.wrapper')).toHaveJSProperty('inert', false);
});
