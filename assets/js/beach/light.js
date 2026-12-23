---
# Jekyll stamps the build into the import below.
---
/*
 * The light and the weather: the five scenes of the day, how the visitor's
 * local time blends between them, the day's weather and what it does to the
 * light, and the colours this lends the paper (--paper-light,
 * --color-muted, --paper-shadow-x and --sun-x). Plain functions of a scene,
 * no drawing; main.js applies them.
 */
import { lerp, lerp3, luma } from './util.js?v={{ site.time | date: "%s" }}';

// Lighting presets. Colours are linear RGB; sun elevation and azimuth are in
// degrees (azimuth 0 is straight out to sea).
const SCENES = {
    night:  { el: 12, az: -22, sun: [0.11, 0.13, 0.18], zenith: [0.004, 0.008, 0.022], horizon: [0.033, 0.057, 0.105], stars: 1 },
    dawn:   { el: -3, az: -25, sun: [0.45, 0.25, 0.28], zenith: [0.03, 0.05, 0.16], horizon: [0.55, 0.32, 0.32], stars: 0.2 },
    day:    { el: 50, az: -35, sun: [1.6, 1.5, 1.35], zenith: [0.05, 0.2, 0.62], horizon: [0.45, 0.62, 0.85], stars: 0 },
    golden: { el: 6, az: 22, sun: [2.2, 1.2, 0.5], zenith: [0.05, 0.14, 0.42], horizon: [0.95, 0.55, 0.25], stars: 0 },
    dusk:   { el: -4, az: 10, sun: [0.5, 0.22, 0.2], zenith: [0.025, 0.035, 0.12], horizon: [0.6, 0.25, 0.2], stars: 0.25 }
};

// Local hour -> scene, blended linearly between neighbouring keyframes.
const TIMELINE = [
    [0, 'night'], [5, 'night'], [6, 'dawn'], [7.5, 'golden'], [10, 'day'],
    [16, 'day'], [18, 'golden'], [19.3, 'dusk'], [20.5, 'night'], [24, 'night']
];

// Weather: cloud cover, rain, fog and wind, each 0..1, and how far the sky
// closes over (overcast), which dims and greys the light.
const WEATHERS = {
    clear:  { cloud: 0.5, rain: 0, fog: 0, wind: 0.3, overcast: 0 },
    cloudy: { cloud: 0.85, rain: 0, fog: 0.1, wind: 0.5, overcast: 0.65 },
    rain:   { cloud: 1, rain: 1, fog: 0.3, wind: 0.8, overcast: 1 },
    fog:    { cloud: 0.5, rain: 0, fog: 1, wind: 0.1, overcast: 0.5 }
};

export const CHOICES = ['auto', 'dawn', 'day', 'golden', 'dusk', 'night'];
export const WEATHER_CHOICES = ['auto', 'clear', 'cloudy', 'rain', 'fog'];

// Part of the way from one scene, or one weather, to another.
export function blend(a, b, k) {
    return Object.fromEntries(Object.keys(b).map(key =>
        [key, (Array.isArray(b[key]) ? lerp3 : lerp)(a[key], b[key], k)]));
}

// The scene or the weather a choice stands for right now.
export function sceneFor(choice) {
    const now = new Date();
    return SCENES[choice] || sceneForHour(now.getHours() + now.getMinutes() / 60);
}
export function weatherFor(choice) {
    return WEATHERS[choice] || WEATHERS[weatherOfTheDay()];
}

function sceneForHour(hour) {
    for (let i = 1; i < TIMELINE.length; i++) {
        const start = TIMELINE[i - 1];
        const end = TIMELINE[i];
        if (hour <= end[0]) {
            return blend(SCENES[start[1]], SCENES[end[1]], (hour - start[0]) / (end[0] - start[0]));
        }
    }
    return SCENES.night;
}

// 'auto' gives each day its own weather, mostly fair.
function weatherOfTheDay() {
    const date = new Date();
    const seed = date.getFullYear() * 372 + date.getMonth() * 31 + date.getDate();
    const r = Math.abs(Math.sin(seed * 12.9898) * 43758.5453) % 1;
    return r < 0.55 ? 'clear' : r < 0.78 ? 'cloudy' : r < 0.9 ? 'fog' : 'rain';
}

// The light under this weather: clouds dim the sun and turn the sky grey,
// rain darkens it further, fog pales the horizon and hides the stars.
export function weathered(scene, weather) {
    function grey(color) {
        const l = luma(color);
        return [l, l, l * 1.05];
    }
    function times(c, k) { return c.map(v => v * k); }
    const dim = 1 - 0.75 * weather.overcast - 0.1 * weather.rain;
    const darken = 1 - 0.3 * weather.rain;
    const mid = grey(lerp3(scene.horizon, scene.zenith, 0.5));
    const zenith = lerp3(scene.zenith, times(mid, 0.9), 0.75 * weather.overcast);
    let horizon = lerp3(scene.horizon, times(mid, 1.1), 0.6 * weather.overcast);
    horizon = lerp3(horizon, times(grey(horizon), 1.1), 0.4 * weather.fog);
    return {
        el: scene.el,
        az: scene.az,
        sun: times(scene.sun, dim),
        zenith: times(zenith, darken),
        horizon: times(horizon, darken),
        stars: scene.stars * Math.max(0, 1 - 0.9 * weather.overcast - 0.8 * weather.fog)
    };
}

export function sunDirection(scene) {
    const el = scene.el * Math.PI / 180;
    const az = scene.az * Math.PI / 180;
    return [Math.sin(az) * Math.cos(el), Math.sin(el), Math.cos(az) * Math.cos(el)];
}

// The light falling on the paper: warm at golden hour, cool and dim at
// night. The stylesheet multiplies the paper by this colour.
export function paperLight(scene) {
    const sunUp = Math.max(0, Math.sin(scene.el * Math.PI / 180));
    const light = [0, 1, 2].map(i => scene.sun[i] * sunUp + scene.horizon[i] * 0.6 + scene.zenith[i] * 0.4);
    const peak = Math.max(light[0], light[1], light[2]);
    const brightness = 0.88 + 0.12 * Math.min(1, luma(light));
    const rgb = light.map(channel => Math.round(255 * brightness * lerp(1, channel / peak, 0.1)));
    return 'rgb(' + rgb.join(' ') + ')';
}

// Grey ink for dates and summaries, darkened as the paper's light dims so
// it keeps at least 4.5:1 contrast (aiming at 5:1, allowing for the grain).
export function mutedInk(scene) {
    const paper = [246, 241, 231];
    const light = paperLight(scene).match(/[\d.]+/g).map(Number);
    function luminance(rgb) {
        const c = rgb.map(v => {
            v /= 255;
            return v <= 0.04045 ? v / 12.92 : Math.pow((v + 0.055) / 1.055, 2.4);
        });
        return 0.2126 * c[0] + 0.7152 * c[1] + 0.0722 * c[2];
    }
    const lit = luminance(paper.map((v, i) => v * light[i] / 255 * 0.9));
    const grey = [111, 106, 98];
    const ink = [43, 38, 33];
    for (let k = 0; k <= 1; k += 0.05) {
        const rgb = grey.map((v, i) => Math.round(lerp(v, ink[i], k)));
        if ((lit + 0.05) / (luminance(rgb) + 0.05) >= 5) return 'rgb(' + rgb.join(' ') + ')';
    }
    return 'rgb(' + ink.join(' ') + ')';
}

// Horizontal shadow offset for the paper: away from the sun or moon, and
// longer when it is low.
export function paperShadowX(scene) {
    const az = scene.az * Math.PI / 180;
    const el = Math.max(scene.el, 5) * Math.PI / 180;
    return Math.round(-Math.sin(az) * Math.cos(el) / Math.sin(el + 0.35) * 10);
}

// Which side of the view the sun or moon is on: -1 left to 1 right. The
// header's glass catches the light on that side.
export function sunSide(scene) {
    return Math.max(-1, Math.min(1, Math.sin(scene.az * Math.PI / 180) * 2.5));
}

// True after the first page of a visit, so later pages show the scene at
// once instead of fading it in again. Storage may be unavailable.
