import { lerp, lerp3, luma } from './math.js';

// Lighting presets. Colours are linear RGB; sun elevation and azimuth are in
// degrees (azimuth 0 is straight out to sea).
const SCENES = {
    dawn:   { el: -3, az: -25, sun: [0.45, 0.25, 0.28], zenith: [0.03, 0.05, 0.16], horizon: [0.55, 0.32, 0.32], stars: 0.2 },
    day:    { el: 50, az: -35, sun: [1.6, 1.5, 1.35], zenith: [0.05, 0.2, 0.62], horizon: [0.45, 0.62, 0.85], stars: 0 },
    golden: { el: 6, az: 22, sun: [2.2, 1.2, 0.5], zenith: [0.05, 0.14, 0.42], horizon: [0.95, 0.55, 0.25], stars: 0 },
    dusk:   { el: -4, az: 10, sun: [0.5, 0.22, 0.2], zenith: [0.025, 0.035, 0.12], horizon: [0.6, 0.25, 0.2], stars: 0.25 },
    night:  { el: 12, az: -22, sun: [0.11, 0.13, 0.18], zenith: [0.004, 0.008, 0.022], horizon: [0.033, 0.057, 0.105], stars: 1 }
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

export const CHOICES = ['auto', ...Object.keys(SCENES)];
export const WEATHER_CHOICES = ['auto', ...Object.keys(WEATHERS)];

// Part of the way from one scene, or one weather, to another.
export function blend(a, b, k) {
    // Keep exact presets at the ends of a fade. Their identity also lets
    // the renderer skip redundant updates while a scene is paused.
    if (k <= 0) return a;
    if (k >= 1) return b;
    return Object.fromEntries(Object.keys(b).map(key =>
        [key, (Array.isArray(b[key]) ? lerp3 : lerp)(a[key], b[key], k)]));
}

function localHour(now = new Date()) {
    return now.getHours() + now.getMinutes() / 60;
}

// The static beach uses the nearest keyframe. The paper and the live beach
// blend continuously between the same two times.
export function sceneName(choice, now) {
    if (choice !== 'auto') return choice;
    const hour = localHour(now);
    return TIMELINE.reduce((best, frame) =>
        Math.abs(hour - best[0]) < Math.abs(hour - frame[0]) ? best : frame)[1];
}

export function weatherName(choice, now) {
    return choice === 'auto' ? weatherOfTheDay(now) : choice;
}

// The scene or the weather a choice stands for right now.
export function sceneFor(choice, now) {
    return SCENES[choice] || sceneForHour(localHour(now));
}
export function weatherFor(choice, now) {
    return WEATHERS[weatherName(choice, now)];
}

function sceneForHour(hour) {
    for (let i = 1; i < TIMELINE.length; i++) {
        const start = TIMELINE[i - 1];
        const end = TIMELINE[i];
        if (hour <= end[0]) {
            if (start[1] === end[1]) return SCENES[start[1]];
            return blend(SCENES[start[1]], SCENES[end[1]], (hour - start[0]) / (end[0] - start[0]));
        }
    }
    return SCENES.night;
}

// 'auto' gives each day its own weather, mostly fair.
function weatherOfTheDay(date = new Date()) {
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
