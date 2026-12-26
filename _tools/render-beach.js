// Refresh the static backgrounds from the real shaders. Run against the
// locally served site on a machine with hardware WebGL, outside CI.
import { chromium } from 'playwright';
import { mkdir, readFile, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { parseArgs } from 'node:util';
import { CHOICES, WEATHER_CHOICES } from '../assets/js/beach/light.js';

const site = process.env.TEST_SITE || 'http://127.0.0.1:4000/';
const output = join(import.meta.dirname, '../assets/img/beach');
const { values } = parseArgs({ options: { check: { type: 'boolean' } } });

// Runs in the browser. Changing a paused preset draws one full frame.
// Copy it in the same task, before the browser clears the WebGL buffer.
async function captureFrame({ scene, weather }) {
    const { beach } = await import('/assets/js/beach/start.js');
    beach.setScene(scene);
    beach.setWeather(weather);
    const still = document.createElement('canvas');
    still.width = 1152;
    still.height = 720;
    const context = still.getContext('2d');
    context.imageSmoothingQuality = 'high';
    context.drawImage(document.querySelector('canvas.scene'), 0, 0, still.width, still.height);
    const strip = context.getImageData(still.width / 2, 0, 1, still.height).data;
    if (!strip.some((value, index) => index % 4 !== 3 && value > 0)) {
        throw new Error('Empty frame for ' + scene + ' / ' + weather);
    }
    return still.toDataURL('image/webp', 0.68).split(',')[1];
}

async function render(browser) {
    const page = await browser.newPage({
        viewport: { width: 1280, height: 800 },
        deviceScaleFactor: 2,
        reducedMotion: 'reduce'
    });
    // Fix the breaking wave, gulls and spray when comparing weather.
    await page.clock.setFixedTime(new Date('2026-12-26T10:07:45Z'));
    await page.addInitScript(() => {
        sessionStorage.setItem('beach-quality', 'high');
        let seed = 30;
        Math.random = () => (seed = seed * 16807 % 2147483647) / 2147483647;
    });
    await page.goto(new URL('?scene=day&weather=clear', site).href);
    await page.waitForSelector('html.has-beach, html.static-beach');
    if (!await page.locator('html.has-beach').count()) {
        throw new Error('Enable hardware WebGL and turn off data saving to render the stills');
    }

    const frames = new Map();
    for (const scene of CHOICES.slice(1)) {
        for (const weather of WEATHER_CHOICES.slice(1)) {
            const image = await page.evaluate(captureFrame, { scene, weather });
            frames.set(`${scene}-${weather}.webp`, Buffer.from(image, 'base64'));
        }
    }
    return frames;
}

async function checkFrames(frames) {
    const changed = [];
    for (const [name, frame] of frames) {
        const previous = await readFile(join(output, name));
        if (!frame.equals(previous)) changed.push(name);
    }
    if (changed.length) {
        throw new Error('Beach images differ. Compare on the same GPU and Chrome version.\n' + changed.join('\n'));
    }
    console.log(`All ${frames.size} beach images match byte for byte.`);
}

const browser = await chromium.launch({ channel: 'chrome' });
try {
    // Finish every draw before touching the previous set of images.
    const frames = await render(browser);
    if (values.check) {
        await checkFrames(frames);
    } else {
        await mkdir(output, { recursive: true });
        for (const [name, frame] of frames) await writeFile(join(output, name), frame);
    }
} finally {
    await browser.close();
}
