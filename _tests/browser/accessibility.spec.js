import { fileURLToPath } from 'node:url';
import { test, expect, article } from './fixtures.js';

test.use({ reducedMotion: 'reduce' });

test.beforeEach(async ({ page }) => {
    await page.addInitScript({ path: fileURLToPath(import.meta.resolve('axe-core/axe.min.js')) });
});

async function checkAccessibility(page) {
    const problems = await page.evaluate(async () => {
        await document.fonts.ready;
        const { violations } = await window.axe.run(document, { resultTypes: ['violations'] });
        return violations.flatMap(rule => rule.nodes.map(node => ({
            rule: rule.id, target: node.target, reason: node.failureSummary
        })));
    });
    expect(problems, page.url()).toEqual([]);
}

test('the home page, article, journal and project pages pass axe', async ({ page }) => {
    for (const path of ['/', article, '/notes/', '/projects/', '/projects/affice-draw/support/']) {
        await test.step(path, async () => {
            await page.goto(path + '?scene=day&weather=clear');
            await checkAccessibility(page);
        });
    }
});

test('the mobile menu, Share, beach settings and Zen mode pass axe at night', async ({ page }) => {
    await page.setViewportSize({ width: 375, height: 740 });
    await page.goto(article + '?scene=night&weather=clear');
    await page.waitForSelector('html.has-beach, html.static-beach', { timeout: 15000 });
    for (const [trigger, panel] of [
        ['.menu-button', '#site-links'],
        ['.share-button', '.share-dialog'],
        ['.scene-button', '#scene-panel']
    ]) {
        await test.step(panel, async () => {
            await page.locator(trigger).click();
            await expect(page.locator(panel)).toBeVisible();
            await checkAccessibility(page);
            await page.keyboard.press('Escape');
        });
    }
    await page.locator('.scene-button').click();
    await page.locator('[data-zen]').click();
    await expect(page.locator('.zen-dock')).toBeVisible();
    await checkAccessibility(page);
});
