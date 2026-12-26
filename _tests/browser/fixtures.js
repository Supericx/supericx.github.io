import { test as base } from 'playwright/test';

export { expect } from 'playwright/test';

// The reading tests need a long post with a neighbouring post and a Share link.
export const article = '/The-Foundation-Problem/';

// Return the intercepted request so a test can exercise the page while it
// waits, then explicitly continue or abort the download.
export async function holdRequest(page, url, navigate) {
    const { promise, resolve } = Promise.withResolvers();
    await page.route(url, route => resolve(route), { times: 1 });
    await navigate();
    return promise;
}

// WebKit on macOS uses Option-Tab to include links and buttons by default.
export function tabToNextControl(page) {
    const webkit = page.context().browser().browserType().name() === 'webkit';
    return page.keyboard.press(webkit && process.platform === 'darwin' ? 'Alt+Tab' : 'Tab');
}

// A page can look correct even after a module threw during initialization.
export const test = base.extend({
    page: async ({ page }, use) => {
        const errors = [];
        page.on('pageerror', error => errors.push(error));
        await use(page);
        if (errors.length) throw new AggregateError(errors, 'Uncaught error on ' + page.url());
    }
});
