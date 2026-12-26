import { test, expect } from './fixtures.js';

test.use({ viewport: { width: 560, height: 440 }, reducedMotion: 'reduce' });

function watchContextRequests(page) {
    return page.addInitScript(() => {
        const get = HTMLCanvasElement.prototype.getContext;
        HTMLCanvasElement.prototype.getContext = function(type, ...args) {
            if (type === 'webgl2') window.triedGL = true;
            return get.call(this, type, ...args);
        };
    });
}

test('without popovers the links stay inline and the beach never needs a pause button', async ({ page }) => {
    await page.emulateMedia({ reducedMotion: 'no-preference' });
    await watchContextRequests(page);
    await page.addInitScript(() => { delete HTMLElement.prototype.showPopover; });
    await page.goto('/?scene=day&weather=clear');
    await expect(page.locator('header nav a:visible')).toHaveCount(5);
    await expect(page.locator('.scene-button')).toBeHidden();
    await expect(page.locator('html')).toHaveClass(/static-beach/);
    expect(await page.evaluate(() => window.triedGL)).toBeUndefined();
});

test('data saving loads one selected picture and skips WebGL setup', async ({ page }) => {
    await watchContextRequests(page);
    await page.addInitScript(() => {
        Object.defineProperty(navigator, 'connection', { value: { saveData: true } });
    });
    const requests = [];
    page.on('request', request => requests.push(new URL(request.url()).pathname));
    const still = page.waitForResponse('**/assets/img/beach/golden-cloudy.webp*');
    await page.goto('/?scene=golden&weather=cloudy');
    expect((await still).ok()).toBe(true);
    await expect(page.locator('html')).toHaveClass(/static-beach/);
    expect(await page.evaluate(() => window.triedGL)).toBeUndefined();
    const scene = requests.filter(path => path.includes('/img/beach/') ||
        path.includes('/beach/render/') || path.endsWith('/three.min.js'));
    expect(scene).toEqual(['/assets/img/beach/golden-cloudy.webp']);
});

test('a failed renderer import leaves the scene controls and the selected picture available', async ({ page }) => {
    // Reach the dynamic import even on a runner with no GPU.
    await page.addInitScript(() => {
        const get = HTMLCanvasElement.prototype.getContext;
        HTMLCanvasElement.prototype.getContext = function(type, ...args) {
            if (type !== 'webgl2') return get.call(this, type, ...args);
            return {
                getParameter: () => 'Hardware GPU',
                getExtension: name => name === 'EXT_color_buffer_float' ? {} : null
            };
        };
    });
    await page.route('**/beach/render/main.js*', route => route.abort());
    const failed = page.waitForEvent('requestfailed', request => request.url().includes('/beach/render/main.js'));
    await page.goto('/?scene=night&weather=clear');
    await failed;
    const root = page.locator('html');
    await expect(root).toHaveClass(/static-beach/);
    await page.locator('.scene-button').click();
    await page.locator('#scene-panel [data-scene="day"]').click();
    await expect(root).toHaveAttribute('data-scene', 'day');
    await expect(page.locator('#scene-panel [data-pause]')).toBeHidden();
    expect(await root.evaluate(el => getComputedStyle(el, '::before').backgroundImage)).toContain('day-clear.webp');
});

test('a shader compile error identifies the bad expression and restores the selected still', async ({ page }) => {
    let injected = false;
    const warnings = [];
    page.on('console', message => {
        if (message.type() === 'warning') warnings.push(message.text());
    });
    await page.route('**/beach/render/glsl/scene.js*', route => {
        injected = true;
        return route.fulfill({
            contentType: 'text/javascript',
            body: 'export const SCENE = "void main() { gl_FragColor = missingBeachColor; }";'
        });
    });
    await page.goto('/?scene=dawn&weather=rain');
    const root = page.locator('html');
    await expect(root).toHaveClass(/static-beach/, { timeout: 15000 });
    test.skip(!injected, 'No hardware WebGL available to compile a shader.');
    await expect.poll(() => warnings.join('\n')).toContain('missingBeachColor');
    expect(await root.evaluate(el => getComputedStyle(el, '::before').backgroundImage)).toContain('dawn-rain.webp');
});

test('the live renderer stops drawing when paused and recovers from context loss', async ({ page }) => {
    await page.goto('/?scene=day&weather=clear');
    await page.waitForSelector('html.has-beach, html.static-beach', { timeout: 15000 });
    if (await page.locator('html.static-beach').count()) {
        // A runner without GPU acceleration must still get the fallback.
        const supported = await page.evaluate(() => {
            if (navigator.connection?.saveData) return false;
            const gl = document.createElement('canvas').getContext('webgl2', { failIfMajorPerformanceCaveat: true });
            if (!gl) return false;
            const info = gl.getExtension('WEBGL_debug_renderer_info');
            const name = gl.getParameter(info ? info.UNMASKED_RENDERER_WEBGL : gl.RENDERER);
            const hdr = gl.getExtension('EXT_color_buffer_float') || gl.getExtension('EXT_color_buffer_half_float');
            gl.getExtension('WEBGL_lose_context')?.loseContext();
            return !!hdr && !/swiftshader|llvmpipe|softpipe|software/i.test(name);
        });
        expect(supported, 'expected the live scene on hardware WebGL').toBe(false);
        return;
    }

    const pictures = await page.evaluate(() => performance.getEntriesByType('resource')
        .filter(entry => entry.name.includes('/assets/img/beach/')).map(entry => entry.name));
    expect(pictures, 'live WebGL needs no fallback picture').toEqual([]);
    await page.evaluate(() => {
        const gl = document.querySelector('canvas.scene').getContext('webgl2');
        const draw = gl.drawArrays.bind(gl);
        window.draws = 0;
        gl.drawArrays = (...args) => { window.draws++; draw(...args); };
        window.loss = gl.getExtension('WEBGL_lose_context');
    });
    await page.locator('.scene-button').click();
    await page.locator('#scene-panel [data-weather="rain"]').click();
    const count = () => page.evaluate(() => window.draws);
    expect(await count(), 'a change of weather should redraw the still').toBeGreaterThan(0);
    const toggle = page.locator('#scene-panel [data-pause]');
    await expect(toggle).toHaveText('Play waves');
    const playBounds = await toggle.boundingBox();
    await toggle.click();
    await page.waitForFunction(n => window.draws > n, await count());
    await expect(toggle).toHaveText('Pause waves');
    expect(await toggle.boundingBox(), 'changing the label should keep the button in place').toEqual(playBounds);
    await page.locator('#scene-panel [data-scene="night"]').click();
    await toggle.click();
    await expect(page.locator('.zen-dock [data-pause]')).toHaveText('Play waves');
    const stopped = await count();
    await page.evaluate(() => new Promise(resolve => {
        let frames = 0;
        function next() {
            if (++frames >= 8) resolve();
            else requestAnimationFrame(next);
        }
        requestAnimationFrame(next);
    }));
    expect(await count()).toBe(stopped);
    await page.evaluate(() => {
        for (let i = 0; i < 4; i++) window.dispatchEvent(new Event('resize'));
    });
    expect(await count(), 'duplicate resize notifications should not redraw a paused scene').toBe(stopped);

    const width = () => page.locator('canvas.scene').evaluate(canvas => canvas.width);
    const originalWidth = await width();
    await page.setViewportSize({ width: 590, height: 440 });
    await expect.poll(width).toBeGreaterThan(originalWidth);
    expect(await count(), 'a real resize should redraw the still').toBeGreaterThan(stopped);

    if (await page.evaluate(() => Boolean(window.loss))) {
        await page.evaluate(() => window.loss.loseContext());
        await page.waitForSelector('html.static-beach');
        await page.evaluate(() => window.loss.restoreContext());
        await page.waitForSelector('html.has-beach', { timeout: 15000 });
        await expect(toggle).toHaveText('Play waves');
    }

    // Moving between displays can change the density alone.
    const oldWidth = await width();
    await page.evaluate(() => {
        Object.defineProperty(window, 'devicePixelRatio', { value: 0.5 });
        window.dispatchEvent(new Event('resize'));
    });
    expect(await width()).toBeLessThan(oldWidth);
});
