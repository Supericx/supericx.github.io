// With the site running and Playwright on the Node path, run node --test _tests/menu.cjs.
const { test, before, after } = require('node:test');
const assert = require('node:assert/strict');
const { chromium } = require('playwright');
const site = process.env.TEST_SITE || 'http://127.0.0.1:4000/';
let browser;

before(async () => { browser = await chromium.launch({ channel: 'chrome' }); });
after(async () => { await browser?.close(); });

async function open(t, width, options = {}) {
    const page = await browser.newPage({ viewport: { width, height: 820 }, ...options });
    t.after(() => page.close());
    page.setDefaultTimeout(5000);
    await page.goto(new URL('posts/?scene=night&weather=clear', site).href);
    return page;
}

test('the header marks the current section through navigation and history', async t => {
    const page = await open(t, 1200);
    const current = () => page.locator('header nav a[aria-current]').getAttribute('href');
    assert.equal(await current(), '/posts/');
    await page.locator('header [href="/notes/"]').click();
    await page.waitForSelector('.sheet--notes');
    assert.equal(await current(), '/notes/');
    await page.goBack();
    await page.waitForSelector('.sheet--posts');
    assert.equal(await current(), '/posts/');
});

test('phone menu updates the section, dismisses, and survives a change to desktop width', async t => {
    const page = await open(t, 390, { hasTouch: true, isMobile: true });
    const trigger = page.locator('.menu-button');
    assert.equal(await trigger.innerText(), 'Posts');
    await trigger.tap();
    await page.locator('#site-links:popover-open a[href="/notes/"]').tap();
    await page.locator('.sheet--notes').waitFor();
    assert.equal(await trigger.innerText(), 'Notes');
    assert.equal(await page.locator(':popover-open').count(), 0);
    await trigger.tap();
    await page.setViewportSize({ width: 960, height: 720 });
    await trigger.waitFor({ state: 'hidden' });
    const links = await page.locator('#site-links').boundingBox();
    const bar = await page.locator('.header__bar').boundingBox();
    assert.ok(links.y >= bar.y && links.y + links.height <= bar.y + bar.height);
    assert.ok(links.x >= bar.x && links.x + links.width <= bar.x + bar.width);
});

test('with reduced motion the panel opens still, and the menu works from the keyboard', async t => {
    const page = await open(t, 390, { reducedMotion: 'reduce' });
    await page.locator('.scene-button').click();
    // Without a GPU (as on GitHub's runners) there is no beach and no choice of scene.
    if (await page.evaluate(() => Boolean(window.Beach))) {
        await page.locator('#scene-panel [data-scene="day"]').click();
        assert.equal(await page.locator('#scene-panel [data-scene="day"]').getAttribute('aria-pressed'), 'true');
    }
    assert.equal(await page.locator('#scene-panel').evaluate(el => el.getAnimations().length), 0);
    await page.keyboard.press('Escape');
    await page.locator('.menu-button').focus();
    await page.keyboard.press('Enter');
    await page.keyboard.press('Tab');
    assert.ok(await page.locator('#site-links a').first().evaluate(el => document.activeElement === el));
    await page.keyboard.press('Escape');
    assert.ok(await page.locator('.menu-button').evaluate(el => document.activeElement === el));
});

test('without scripts the links remain usable on a narrow phone', async t => {
    const page = await open(t, 320, { javaScriptEnabled: false });
    assert.equal(await page.locator('header nav a:visible').count(), 4);
    assert.equal(await page.locator('header button:visible').count(), 0);
    await page.locator('header a[href="/notes/"]').click();
    await page.locator('.sheet--notes').waitFor();
});
