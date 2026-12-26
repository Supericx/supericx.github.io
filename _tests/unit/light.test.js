import assert from 'node:assert/strict';
import test from 'node:test';
import {
    CHOICES, WEATHER_CHOICES, sceneFor, sceneName, sunDirection, weatherFor, weatherName, weathered
} from '../../assets/js/beach/light.js';
import { paperStyle } from '../../assets/js/beach/paper.js';

const localTime = (hour, minute = 0) => new Date(2026, 0, 1, hour, minute);

test('automatic stills pick the nearest sky while the light blends between keyframes', () => {
    assert.equal(sceneName('auto', localTime(5, 29)), 'night');
    assert.equal(sceneName('auto', localTime(5, 30)), 'dawn');
    const halfway = sceneFor('auto', localTime(5, 30));
    const night = sceneFor('night');
    const dawn = sceneFor('dawn');
    assert.equal(halfway.el, (night.el + dawn.el) / 2);
    assert.deepEqual(sceneFor('auto', localTime(6)), dawn);
    // A stable reference lets paused scenes skip redundant GPU frames.
    assert.equal(sceneFor('auto', localTime(12)), sceneFor('auto', localTime(13)));
    assert.equal(sceneFor('auto', localTime(23, 59)), sceneFor('auto', localTime(0)));
});

test('automatic weather is stable throughout each local calendar day', () => {
    const seen = new Set();
    for (let day = 1; day <= 366; day++) {
        const name = weatherName('auto', new Date(2024, 0, day));
        assert.equal(weatherName('auto', new Date(2024, 0, day, 23, 59)), name);
        assert.equal(weatherFor('auto', new Date(2024, 0, day, 12)), weatherFor(name));
        seen.add(name);
    }
    assert.deepEqual(seen, new Set(WEATHER_CHOICES.filter(name => name !== 'auto')));
});

function channels(color) {
    assert.match(color, /^rgb\(\d+ \d+ \d+\)$/);
    const rgb = color.match(/\d+/g).map(Number);
    assert.ok(rgb.every(value => value <= 255));
    return rgb;
}

function luminance(rgb) {
    const weights = [0.2126, 0.7152, 0.0722];
    return rgb.reduce((sum, channel, i) => {
        const v = channel / 255;
        return sum + weights[i] * (v <= 0.04045 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4);
    }, 0);
}

test('muted text stays legible on shaded paper throughout the day and in every preset', () => {
    const skies = CHOICES.slice(1).map(name => sceneFor(name));
    for (let minute = 0; minute < 1440; minute += 15) skies.push(sceneFor('auto', localTime(0, minute)));
    for (const sky of skies) {
        assert.ok(Math.abs(Math.hypot(...sunDirection(sky)) - 1) < 1e-12);
        for (const weather of WEATHER_CHOICES.slice(1)) {
            const styles = paperStyle(weathered(sky, weatherFor(weather)));
            const light = channels(styles['--paper-light']);
            // Multiply the stylesheet's paper colour by its light, allowing for grain.
            const paper = [246, 241, 231].map((value, i) => value * light[i] / 255 * 0.9);
            const ink = channels(styles['--color-muted']);
            assert.ok((luminance(paper) + 0.05) / (luminance(ink) + 0.05) >= 4.5, weather);
        }
    }
});
