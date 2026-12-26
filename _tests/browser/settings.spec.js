import { test, expect } from './fixtures.js';
import { CHOICES, WEATHER_CHOICES } from '../../assets/js/beach/light.js';

test.use({ timezoneId: 'UTC' });

// Run the controls, clock and audio tests on the same path on any GPU.
test.beforeEach(async ({ page }) => {
    await page.addInitScript(() => {
        const get = HTMLCanvasElement.prototype.getContext;
        HTMLCanvasElement.prototype.getContext = function(type, ...args) {
            return type === 'webgl2' ? null : get.call(this, type, ...args);
        };
    });
});

async function visit(page, path = '/') {
    await page.goto(path);
    await expect(page.locator('html')).toHaveClass(/static-beach/);
}

function blockStorage(page) {
    return page.addInitScript(() => {
        for (const name of ['localStorage', 'sessionStorage']) {
            Object.defineProperty(window, name, {
                get() { throw new DOMException('Storage disabled', 'SecurityError'); }
            });
        }
    });
}

test('a missing sound module leaves the scene controls usable', async ({ page }) => {
    await page.route('**/js/surf-sound.js*', route => route.abort());
    await visit(page, '/?scene=day');
    await page.locator('.scene-button').click();
    await expect(page.locator('#scene-panel [data-sound]')).toBeHidden();
    await page.locator('#scene-panel [data-scene="night"]').click();
    await expect(page.locator('html')).toHaveAttribute('data-scene', 'night');
    await page.locator('[data-zen]').click();
    await expect(page.locator('.zen-dock [data-sound]')).toBeHidden();
    await expect(page.locator('.zen-dock [data-scene="night"]')).toHaveAttribute('aria-pressed', 'true');
});

test('a missing beach module still allows sound and page changes', async ({ page }) => {
    await page.route('**/beach/start.js*', route => route.abort());
    await page.goto('/');
    await page.locator('.scene-button').click();
    await expect(page.locator('#scene-panel [data-sound]')).toBeVisible();
    await expect(page.locator('#scene-panel [data-scene]:visible, #scene-panel [data-weather]:visible')).toHaveCount(0);
    await page.keyboard.press('Escape');
    await page.locator('header a[href="/notes/"]').click();
    await expect(page.locator('.sheet--notes')).toBeVisible();
});

test('scene controls work without downloading the renderer', async ({ page }) => {
    const requests = [];
    page.on('request', request => requests.push(new URL(request.url()).pathname));
    const sky = page.waitForResponse('**/assets/img/beach/night-clear.webp*');
    await visit(page, '/posts/?scene=night&weather=clear&tag=sky');
    expect((await sky).ok()).toBe(true);
    expect(requests.filter(path => path.startsWith('/assets/img/beach/'))).toHaveLength(1);
    expect(requests.filter(path => path.endsWith('/three.min.js') || path.includes('/beach/render/'))).toEqual([]);
    const root = page.locator('html');
    await expect(root).toHaveAttribute('data-scene', 'night');
    const paperLight = () => root.evaluate(el => el.style.getPropertyValue('--paper-light'));
    const night = await paperLight();
    expect(night).toBeTruthy();
    await page.locator('.scene-button').click();
    await expect(page.locator('#scene-panel [data-pause]')).toBeHidden();
    await page.locator('#scene-panel [data-scene="day"]').click();
    expect(await paperLight()).not.toBe(night);
    await page.locator('#scene-panel [data-weather="rain"]').click();
    await expect(root).toHaveAttribute('data-weather', 'rain');
    expect(new URL(page.url()).search).toBe('?tag=sky');

    await page.reload();
    await expect(root).toHaveAttribute('data-scene', 'day');
    await expect(root).toHaveAttribute('data-weather', 'rain');
    await expect(page.locator('.zen-dock [data-weather="rain"]')).toHaveAttribute('aria-pressed', 'true');
});

test('every time and weather preset has a matching, decodable static picture', async ({ page }) => {
    await visit(page);
    for (const group of ['#scene-panel', '.zen-dock']) {
        const options = page.locator(group);
        expect(await options.locator('[data-scene]').evaluateAll(items => items.map(el => el.dataset.scene))).toEqual(CHOICES);
        expect(await options.locator('[data-weather]').evaluateAll(items => items.map(el => el.dataset.weather))).toEqual(WEATHER_CHOICES);
    }
    const missing = await page.evaluate(async ({ scenes, weathers }) => {
        const { beach } = await import('/assets/js/beach/start.js');
        const errors = [];
        for (const scene of scenes) {
            beach.setScene(scene);
            for (const weather of weathers) {
                beach.setWeather(weather);
                const path = '/assets/img/beach/' + scene + '-' + weather + '.webp';
                const background = getComputedStyle(document.documentElement, '::before').backgroundImage;
                const image = new Image();
                image.src = path;
                const decoded = await image.decode().then(() => true, () => false);
                if (!decoded || !background.includes(path)) errors.push(path);
            }
        }
        return errors;
    }, { scenes: CHOICES.slice(1), weathers: WEATHER_CHOICES.slice(1) });
    expect(missing).toEqual([]);
});

test('automatic choices override saved settings and follow the local clock', async ({ page }) => {
    await page.clock.install({ time: new Date('2026-12-26T05:29:30Z') });
    await visit(page);
    await page.locator('.scene-button').click();
    const panel = page.locator('#scene-panel');
    await panel.locator('[data-scene="day"]').click();
    await panel.locator('[data-weather="rain"]').click();
    await visit(page, '/?scene=auto&weather=auto');
    // Data attributes on the root describe the visible sky. A click on
    // another element must not replace the automatic choice.
    await page.locator('.scene-button').click();
    await expect(panel.locator('[data-scene="auto"]')).toHaveAttribute('aria-pressed', 'true');
    await expect(panel.locator('[data-weather="auto"]')).toHaveAttribute('aria-pressed', 'true');
    await expect(page.locator('html')).toHaveAttribute('data-scene', 'night');
    await page.clock.fastForward(61_000);
    await expect(page.locator('html')).toHaveAttribute('data-scene', 'dawn');
    await visit(page);
    await expect(panel.locator('[data-scene="day"]')).toHaveAttribute('aria-pressed', 'true');
});

test('motion follows the OS, remembers a pause, and only overrides reduced motion on request', async ({ page }) => {
    await visit(page);
    // Without a GPU, the pause button is hidden. Check the controller directly.
    const paused = () => page.evaluate(async () => (await import('/assets/js/beach/start.js')).beach.paused());
    expect(await paused()).toBe(false);
    await page.emulateMedia({ reducedMotion: 'reduce' });
    await expect.poll(paused).toBe(true);
    await page.evaluate(async () => (await import('/assets/js/beach/start.js')).beach.setPaused(false));
    expect(await paused()).toBe(false);
    await page.reload();
    expect(await paused()).toBe(true);
    await page.emulateMedia({ reducedMotion: 'no-preference' });
    await expect.poll(paused).toBe(false);
    const changes = await page.evaluate(async () => {
        const { beach } = await import('/assets/js/beach/start.js');
        const events = [];
        document.addEventListener('beach:paused', event => events.push(event.detail));
        beach.setPaused(true);
        beach.setPaused(true);
        return events;
    });
    expect(changes).toEqual([true]);
    await page.reload();
    expect(await paused()).toBe(true);
});

test('blocked storage leaves the local controls usable', async ({ page }) => {
    await blockStorage(page);
    await visit(page, '/?scene=night&weather=rain');
    const result = await page.evaluate(async () => {
        const { beach } = await import('/assets/js/beach/start.js');
        beach.setScene('dusk');
        beach.setWeather('fog');
        beach.setPaused(true);
        return [beach.scene(), beach.weather(), beach.rain(), beach.paused()];
    });
    expect(result).toEqual(['dusk', 'fog', 0, true]);
    await page.locator('header a[href="/notes/"]').click();
    await expect(page.locator('.sheet--notes')).toBeVisible();
    await page.goBack();
    await expect(page.locator('.sheet--home')).toBeVisible();
});

test('refused Web Audio starts neither sound nor automatic retries on reload', async ({ page }) => {
    await page.addInitScript(() => {
        if (!sessionStorage.getItem('attempts')) localStorage.setItem('beach-sound', 'on');
        window.AudioContext = class {
            constructor() {
                sessionStorage.setItem('attempts', Number(sessionStorage.getItem('attempts')) + 1);
                throw new DOMException('Web Audio disabled', 'NotAllowedError');
            }
        };
    });
    const attempts = () => page.evaluate(() => sessionStorage.getItem('attempts'));
    const toggle = page.locator('#scene-panel [data-sound]');
    await visit(page);
    await page.locator('.scene-button').click();
    await expect(toggle).toBeVisible();
    await expect(toggle).toHaveAttribute('aria-pressed', 'false');
    expect(await attempts()).toBe('1');
    await page.reload();
    await page.locator('.scene-button').click();
    await expect(toggle).toBeVisible();
    expect(await attempts()).toBe('1');
    await toggle.click();
    expect(await attempts()).toBe('2');
    await expect(toggle).toHaveAttribute('aria-pressed', 'false');
});

test('surf sound stops its work when hidden and resumes only while enabled', async ({ page }) => {
    await page.clock.install();
    await page.addInitScript(() => {
        // Exercise Web Audio but keep the test silent. Count changes to the
        // filters and gains, even when the audio clock itself is suspended.
        window.updates = 0;
        const target = AudioParam.prototype.setTargetAtTime;
        AudioParam.prototype.setTargetAtTime = function(...args) {
            window.updates++;
            return target.apply(this, args);
        };
        window.AudioContext = class extends AudioContext {
            constructor() {
                super();
                window.audio = this;
            }
            get destination() { return this.createGain(); }
        };
        window.hideTab = hidden => {
            Object.defineProperty(document, 'hidden', { configurable: true, value: hidden });
            document.dispatchEvent(new Event('visibilitychange'));
        };
    });
    await visit(page, '/?weather=rain');
    await page.locator('.scene-button').click();
    const toggle = page.locator('#scene-panel [data-sound]');
    await toggle.click();
    await page.waitForFunction(() => window.audio.state === 'running' && window.updates > 1);
    const stopped = await page.evaluate(() => {
        window.hideTab(true);
        return window.updates;
    });
    await page.waitForFunction(() => window.audio.state === 'suspended');
    await page.clock.fastForward(1000);
    expect(await page.evaluate(() => window.updates)).toBe(stopped);
    await page.evaluate(() => window.hideTab(false));
    await page.waitForFunction(n => window.audio.state === 'running' && window.updates > n + 1, stopped);
    await toggle.click();
    await page.clock.fastForward(1300);
    await page.waitForFunction(() => window.audio.state === 'suspended');
    await expect(toggle).toHaveAttribute('aria-pressed', 'false');
});

for (const blocked of [false, true]) {
    const storage = blocked ? 'blocked storage' : 'saved preferences';
    test('Back and Forward respect preview URLs with ' + storage, async ({ page }) => {
        if (blocked) await blockStorage(page);
        await visit(page, '/posts/?scene=night&weather=rain&source=preview');
        await page.locator('header a[href="/notes/"]').click();
        await expect(page.locator('.sheet--notes')).toBeVisible();
        await page.locator('.scene-button').click();
        await page.locator('#scene-panel [data-scene="day"]').click();
        await page.locator('#scene-panel [data-weather="clear"]').click();
        await page.goBack();
        await expect(page.locator('.sheet--posts')).toBeVisible();
        await expect(page).toHaveURL('/posts/?scene=night&weather=rain&source=preview');
        await expect(page.locator('html')).toHaveAttribute('data-scene', 'night');
        await expect(page.locator('html')).toHaveAttribute('data-weather', 'rain');
        await expect(page.locator('#scene-panel [data-scene="night"]')).toHaveAttribute('aria-pressed', 'true');
        await expect(page.locator('.zen-dock [data-weather="rain"]')).toHaveAttribute('aria-pressed', 'true');
        await page.goForward();
        await expect(page.locator('.sheet--notes')).toBeVisible();
        await expect(page.locator('html')).toHaveAttribute('data-scene', 'day');
        await expect(page.locator('html')).toHaveAttribute('data-weather', 'clear');
        if (!blocked) {
            await page.reload();
            await expect(page.locator('html')).toHaveAttribute('data-scene', 'day');
            await expect(page.locator('html')).toHaveAttribute('data-weather', 'clear');
        }
    });
}

test('the first-paint cache follows preferences, never a temporary preview', async ({ page }) => {
    // A 2D canvas exercises the real snapshot writer on runners without a GPU.
    const capture = () => page.evaluate(async () => {
        const { createStill } = await import('/assets/js/beach/render/still.js');
        const canvas = document.createElement('canvas');
        const light = document.documentElement.style.getPropertyValue('--paper-light');
        createStill(canvas).take({ '--paper-light': light });
        return light;
    });
    const cachedLight = () => page.evaluate(() =>
        JSON.parse(localStorage.getItem('beach-still'))?.light['--paper-light'] ?? null
    );
    await visit(page);
    await page.locator('.scene-button').click();
    await page.locator('#scene-panel [data-scene="day"]').click();
    const saved = await capture();
    await visit(page, '/?scene=night&weather=rain');
    expect(await cachedLight()).toBe(saved);
    expect(await capture()).not.toBe(saved);
    await visit(page, '/notes/');
    expect(await cachedLight()).toBe(saved);

    await page.locator('.scene-button').click();
    await page.locator('#scene-panel [data-scene="dawn"]').click();
    expect(await cachedLight()).toBeNull();
});

test('first paint ignores malformed cached colours and future snapshots', async ({ page }) => {
    // Inspect the inline script before the renderer replaces its colours.
    await page.route('**/beach/start.js*', route => route.abort());
    await page.addInitScript(() => {
        const canvas = document.createElement('canvas');
        canvas.width = canvas.height = 1;
        localStorage.setItem('beach-still', JSON.stringify({
            at: Date.now() + (location.pathname === '/' ? 60000 : -1000),
            image: canvas.toDataURL('image/png'),
            bands: { toString: 1 },
            light: { '--paper-light': { toString: 1 }, '--color-paper': 'red', '--sun-x': '0.75' }
        }));
    });
    await page.goto('/');
    const property = key => page.locator('html').evaluate((root, name) => root.style.getPropertyValue(name), key);
    expect(await property('--still')).toBe('');
    expect(await property('--sun-x')).toBe('');
    await page.goto('/posts/');
    expect(await property('--still')).toContain('data:image/png;base64,');
    expect(await property('--sun-x')).toBe('0.75');
    expect(await property('--paper-light')).toBe('');
    expect(await property('--color-paper')).toBe('');
    expect(await property('--still-bands')).toBe('');
});
