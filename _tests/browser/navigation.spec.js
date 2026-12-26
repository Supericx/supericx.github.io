import { test, expect, article, holdRequest, tabToNextControl } from './fixtures.js';

async function scrollToArticleText(page, top) {
    await page.evaluate(y => scrollTo({ top: y, behavior: 'instant' }), top);
    await expect.poll(() => page.evaluate(() => scrollY)).toBe(top);
}

test('reload and Back after a reload preserve the position in a post', async ({ page }) => {
    await page.goto(article);
    await scrollToArticleText(page, 640);
    await page.reload();
    await expect.poll(() => page.evaluate(() => scrollY)).toBe(640);

    await page.evaluate(() => scrollTo({ top: document.body.scrollHeight, behavior: 'instant' }));
    const end = await page.evaluate(() => scrollY);
    await page.locator('.post-nav a').first().click();
    await page.waitForURL(url => url.pathname !== article);
    await page.reload();
    await page.goBack();
    await expect(page.locator('link[rel=canonical]')).toHaveAttribute('href', new RegExp(article + '$'));
    await expect.poll(() => page.evaluate(() => scrollY)).toBe(end);
});

test('printing from Zen shows the article without controls or navigation', async ({ page }) => {
    await page.emulateMedia({ reducedMotion: 'reduce' });
    await page.goto(article);
    await page.locator('.scene-button').click();
    await page.locator('[data-zen]').click();
    const dock = page.locator('.zen-dock');
    await expect(dock).toBeVisible();
    await page.emulateMedia({ media: 'print' });
    await expect(page.locator('.post__title')).toBeVisible();
    await expect(page.locator('.prose')).toBeVisible();
    await expect(page.locator('.paper')).toHaveCSS('background-image', 'none');
    await expect(page.locator('nav:visible, button:visible, canvas:visible, .zen-dock:visible')).toHaveCount(0);
    await page.emulateMedia({ media: 'screen' });
    await expect(dock).toBeVisible();
});

test('keyboard navigation returns to the selected post on Back', async ({ page }) => {
    await page.goto('/posts/');
    const posts = page.locator('.toc__row');
    await posts.nth(1).press('Enter');
    await expect(page.locator('.sheet--post .paper')).toBeFocused();
    await page.goBack();
    await expect(posts.nth(1)).toBeFocused();
    await tabToNextControl(page);
    await expect(posts.nth(2)).toBeFocused();
});

test('a link to a section on another page moves focus to that section', async ({ page }) => {
    await page.goto('/');
    const link = page.locator('.project-preview');
    const target = new URL(await link.getAttribute('href'), page.url()).hash;
    await link.press('Enter');
    await expect(page.locator(target)).toBeFocused();
    await page.evaluate(() => scrollTo({ top: 0, behavior: 'instant' }));
    await page.goBack();
    await expect(link).toBeFocused();
    await page.goForward();
    await expect(page.locator(target)).toBeFocused();
    await expect.poll(() => page.evaluate(() => scrollY)).toBe(0);
});

test('Back restores the start of a language jump even if the browser scrolls before popstate', async ({ page }) => {
    await page.emulateMedia({ reducedMotion: 'reduce' });
    await page.goto('/projects/affice-draw/support/?scene=day');
    // WebKit scrolls before popstate. Force that event order in other browsers too.
    await page.evaluate(() => {
        addEventListener('popstate', () => {
            document.getElementById('zh').scrollIntoView({ behavior: 'instant' });
        }, { capture: true, once: true });
    });
    await page.locator('a[href="#zh"]').press('Enter');
    await page.waitForFunction(() => location.hash === '#zh' && scrollY > 0);
    const translated = await page.evaluate(() => scrollY);
    await page.goBack();
    await page.waitForFunction(() => !location.hash && scrollY === 0);
    await page.goForward();
    await expect.poll(() => page.evaluate(() => scrollY)).toBe(translated);
});

test('a language link during a slow Back stays on the visible page', async ({ page }) => {
    await page.goto('/projects/');
    const support = '/projects/affice-draw/support/';
    await page.locator('.project-links a[href="' + support + '"]').click();
    await expect(page.locator('.sheet--project-page')).toBeVisible();

    const pending = await holdRequest(page, '**/projects/', () => page.goBack());
    await page.locator('a[href="#zh"]').press('Enter');
    await pending.abort();
    await expect(page).toHaveURL(support + '#zh');
    await expect(page.locator('#zh')).toBeFocused();
    await expect(page.locator('#zh')).toBeInViewport();
    await page.goBack();
    await expect(page.locator('.sheet--projects')).toBeVisible();
});

test('a slow page change dismisses settings opened during the request', async ({ page }) => {
    await page.goto('/posts/');
    const next = await holdRequest(page, '**/notes/', () => page.locator('header a[href="/notes/"]').click());
    await page.locator('.scene-button').click();
    await expect(page.locator('#scene-panel')).toBeVisible();
    await next.continue();
    await expect(page.locator('.sheet--notes .paper')).toBeFocused();
    await expect(page.locator('#scene-panel')).toBeHidden();

    const back = await holdRequest(page, '**/posts/', () => page.goBack());
    await page.locator('.scene-button').click();
    await page.locator('[data-zen]').click();
    await expect(page.locator('.zen-dock')).toBeFocused();
    await back.continue();
    await expect(page.locator('.sheet--posts .paper')).toBeFocused();
    await expect(page.locator('.wrapper')).toHaveJSProperty('inert', false);
    await expect(page.locator('.zen-dock')).toBeHidden();
});

test('a fragment during slow Forward preserves edits to the visible URL', async ({ page }) => {
    const support = '/projects/affice-draw/support/';
    await page.goto(support + '?scene=night&weather=fog&tag=demo');
    await page.locator('header a[href="/projects/"]').click();
    await expect(page.locator('.sheet--projects')).toBeVisible();
    await page.goBack();
    await expect(page.locator('.sheet--project-page')).toBeVisible();
    await page.locator('.scene-button').click();
    await page.locator('#scene-panel [data-scene="day"]').click();
    await page.keyboard.press('Escape');
    await expect(page).toHaveURL(support + '?weather=fog&tag=demo');

    const pending = await holdRequest(page, '**/projects/', () => page.goForward());
    await page.locator('a[href="#zh"]').press('Enter');
    await pending.abort();
    await expect(page).toHaveURL(support + '?weather=fog&tag=demo#zh');
    await expect(page.locator('#zh')).toBeFocused();
    await expect(page.locator('html')).toHaveAttribute('data-scene', 'day');
});

test('a failed history fetch for a fragment loads the document once', async ({ page }) => {
    await page.goto('/');
    await page.locator('.project-preview').click();
    await expect(page.locator('.sheet--projects')).toBeVisible();
    await page.goBack();
    await expect(page.locator('.sheet--home')).toBeVisible();

    const requests = [];
    await page.route('**/projects/', route => {
        requests.push(route.request().resourceType());
        return requests.length === 1 ? route.abort() : route.continue();
    });
    await page.goForward();
    await expect(page.locator('.sheet--projects')).toBeVisible();
    expect(requests).toEqual(['fetch', 'document']);
    await page.goBack();
    await expect(page.locator('.sheet--home')).toBeVisible();
});

test('a click during a slow Forward preserves the reading position in the post', async ({ page }) => {
    await page.goto('/posts/');
    await page.locator('.toc__row[href="' + article + '"]').click();
    await expect(page.locator('.sheet--post')).toBeVisible();
    const post = page.url();
    await scrollToArticleText(page, 640);
    await page.goBack();
    await expect(page.locator('.sheet--posts')).toBeVisible();

    // Hold the response while the address bar shows the new URL but the
    // previous page is still clickable. Wait for the actual route handler.
    const pending = await holdRequest(page, post, () => page.goForward());
    await page.locator('header a[href="/notes/"]').click();
    await expect(page.locator('.sheet--notes')).toBeVisible();
    await pending.abort();
    await page.goBack();
    await expect(page.locator('.sheet--post')).toBeVisible();
    await expect.poll(() => page.evaluate(() => scrollY)).toBe(640);
});

test('Back reveals the previous page from Zen mode and the scene menu', async ({ page }) => {
    await page.goto('/posts/');
    const canvas = await page.locator('canvas.scene').elementHandle();
    for (const zen of [true, false]) {
        await page.locator('header a[href="/notes/"]').click();
        await expect(page.locator('.sheet--notes')).toBeVisible();
        await page.locator('.scene-button').click();
        await expect(page.locator('#scene-panel')).toBeVisible();
        if (zen) {
            await page.locator('[data-zen]').click();
            await expect(page.locator('.paper')).toBeHidden();
        }
        await page.goBack();
        await expect(page.locator('.sheet--posts .paper')).toBeVisible();
        await expect(page.locator('#scene-panel')).toBeHidden();
        expect(await canvas.evaluate(el => el === document.querySelector('canvas.scene'))).toBe(true);
    }
});

test('Back from the bookmark dismisses Share and returns to the article text', async ({ page }) => {
    await page.goto(article);
    await scrollToArticleText(page, 820);
    await page.locator('.bookmark a').click();
    await page.waitForFunction(() => scrollY === 0);
    await page.locator('.post-actions .share-button').click();
    await expect(page.locator('.share-dialog')).toBeVisible();
    await page.goBack();
    await page.waitForFunction(() => scrollY > 800);
    await expect(page.locator('.share-dialog')).toBeHidden();
});

test('using the bookmark again preserves the next article’s Forward position', async ({ page }) => {
    await page.emulateMedia({ reducedMotion: 'reduce' });
    await page.goto(article);
    const bookmark = page.locator('.bookmark a');
    await scrollToArticleText(page, 820);
    await bookmark.click();
    await expect(page).toHaveURL(article + '#top');
    await page.locator('.post-nav a').first().click();
    await page.waitForURL(url => url.pathname !== article);
    const next = page.url();
    await scrollToArticleText(page, 640);

    await page.goBack();
    await expect(page.locator('link[rel=canonical]')).toHaveAttribute('href', new RegExp(article + '$'));
    await bookmark.click();
    await expect.poll(() => page.evaluate(() => scrollY)).toBe(0);
    await page.goForward();
    await expect(page).toHaveURL(next);
    await expect.poll(() => page.evaluate(() => scrollY)).toBe(640);
});

test('the full reading percentage fits the margin at normal and double text size', async ({ page }) => {
    await page.goto(article);
    for (const [width, textScale] of [[900, 100], [320, 200], [1200, 200]]) {
        await page.setViewportSize({ width, height: 500 });
        await page.evaluate(async size => {
            document.documentElement.style.fontSize = size + '%';
            await document.fonts.ready;
            scrollTo({ top: document.body.scrollHeight, behavior: 'instant' });
        }, textScale);
        const ribbon = page.locator('.bookmark span');
        await expect(ribbon).toHaveText('100%');
        expect(await ribbon.evaluate(el => el.scrollWidth <= el.clientWidth && el.scrollHeight <= el.clientHeight)).toBe(true);
        const mark = await page.locator('.bookmark a').boundingBox();
        const text = await page.locator('.prose').boundingBox();
        expect(mark.x).toBeGreaterThanOrEqual(text.x + text.width);
        expect(mark.x + mark.width).toBeLessThanOrEqual(width);
    }
});

test('an older offset and a damaged focus record can both restore a reading position', async ({ page }) => {
    await page.addInitScript(() => {
        history.replaceState({ paperVisit: 42, paperEntry: 0 }, '');
        const position = sessionStorage.getItem('reloading') ? { top: 820, link: 'length', href: '/gone/' } : 640;
        sessionStorage.setItem('paper-scroll-42', JSON.stringify([null, [], [0, position]]));
        sessionStorage.setItem('reloading', '1');
    });
    await page.goto(article);
    await expect.poll(() => page.evaluate(() => scrollY)).toBe(640);
    await page.reload();
    await expect.poll(() => page.evaluate(() => scrollY)).toBe(820);
    await expect(page.locator('main')).toBeFocused();
});

test('a new stylesheet version triggers one full navigation', async ({ page }) => {
    await page.goto('/posts/');
    const requests = [];
    await page.route('**/notes/', async route => {
        const type = route.request().resourceType();
        requests.push(type);
        if (type !== 'fetch') return route.continue();
        const response = await route.fetch();
        const body = (await response.text()).replace('/main.css?v=', '/main.css?v=new-');
        await route.fulfill({ response, body });
    });
    await page.locator('header a[href="/notes/"]').click();
    await expect(page.locator('.sheet--notes')).toBeVisible();
    expect(requests).toEqual(['fetch', 'document']);
});

test('Back before the navigation module arrives shows the requested page', async ({ page }) => {
    const pending = await holdRequest(page, '**/assets/js/pages.js*', () => page.goto('/projects/', { waitUntil: 'commit' }));
    await expect(page.locator('.sheet--projects')).toBeVisible();

    // Recreate two same-document entries, as they survive a reload. Holding
    // the first request avoids a browser's in-memory module cache on reload.
    await page.evaluate(() => {
        const here = location.href;
        history.replaceState({ paperVisit: 17, paperEntry: 0 }, '', '/');
        history.pushState({ paperVisit: 17, paperEntry: 1 }, '', here);
    });
    await page.goBack({ waitUntil: 'commit' });
    await expect(page).toHaveURL('/');
    await pending.continue();
    await expect(page.locator('.sheet--home')).toBeVisible();
});
