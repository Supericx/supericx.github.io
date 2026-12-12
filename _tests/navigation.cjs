// Run with Jekyll serving locally, Chrome installed and Playwright on the Node path.
// node --test _tests/navigation.cjs
const { test, before, after } = require('node:test');
const assert = require('node:assert/strict');
const { chromium } = require('playwright');
const site = process.env.TEST_SITE || 'http://127.0.0.1:4000/';
let browser;

before(async () => { browser = await chromium.launch({ channel: 'chrome' }); });
after(async () => { await browser?.close(); });

async function open(t, path) {
    const page = await browser.newPage({ viewport: { width: 1200, height: 760 } });
    t.after(() => page.close());
    page.setDefaultTimeout(5000);
    await page.goto(new URL(path, site).href);
    return page;
}

test('reload and Back after a reload preserve the position in a post', async t => {
    const page = await open(t, 'The-Foundation-Problem/');
    await page.evaluate(() => scrollTo({ top: 640, behavior: 'instant' }));
    await page.reload();
    assert.equal(await page.evaluate(() => scrollY), 640);

    await page.evaluate(() => scrollTo({ top: document.body.scrollHeight, behavior: 'instant' }));
    const end = await page.evaluate(() => scrollY);
    await page.locator('.post-nav a').first().click();
    await page.waitForURL(url => url.pathname !== '/The-Foundation-Problem/');
    await page.reload();
    await page.goBack();
    await page.waitForSelector('link[rel=canonical][href$="/The-Foundation-Problem/"]', { state: 'attached' });
    assert.equal(await page.evaluate(() => scrollY), end);
});

test('Back reveals the previous page from Zen mode and the scene menu', async t => {
    const page = await open(t, 'posts/');
    const canvas = await page.locator('canvas.scene').elementHandle();
    for (const zen of [true, false]) {
        await page.locator('header a[href="/notes/"]').click();
        await page.locator('.sheet--notes').waitFor();
        await page.locator('.scene-button').click();
        await page.locator('#scene-panel:popover-open').waitFor();
        if (zen) {
            await page.locator('[data-zen]').click();
            await page.locator('.paper').waitFor({ state: 'hidden' });
        }
        await page.goBack();
        await page.locator('.sheet--posts .paper').waitFor();
        assert.equal(await page.locator('#scene-panel:popover-open').count(), 0);
        assert.ok(await canvas.evaluate(el => el === document.querySelector('canvas.scene')));
    }
});

test('Back from the bookmark dismisses Share and returns to the article text', async t => {
    const page = await open(t, 'The-Foundation-Problem/');
    await page.evaluate(() => scrollTo({ top: 820, behavior: 'instant' }));
    await page.locator('.bookmark a').click();
    await page.waitForFunction(() => scrollY === 0);
    await page.locator('.post-actions .share-button').click();
    await page.locator('.share-dialog[open]').waitFor();
    await page.goBack();
    await page.waitForFunction(() => scrollY > 800);
    assert.equal(await page.locator('.share-dialog[open]').count(), 0);
});
