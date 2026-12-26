/*
 * When each wave comes in and how big it is, straight ahead of the camera:
 * kept once, for the picture (WAVE_CLOCK, the GLSL at the head of render/glsl/surf.js)
 * and for the sound (surf-sound.js, the functions below).
 *
 * Waves are numbered from the start of the hour. Slow sines over the wave
 * number make them uneven without any state to keep, and wrap with the clock.
 */
import { lerp, smoothstep } from './math.js';

export const SURF_PERIOD = 9;            // mean interval, seconds
export const SURF_SPEED = 3;             // towards the shore, metres per second
const WAVE_CYCLE = 3600 / SURF_PERIOD;   // waves in an hour, when the clock wraps
const WAVE_ANGLE = 2 * Math.PI / WAVE_CYCLE;

// Sums of sines, each [amplitude, turns in a cycle, phase].
const DELAY = [[1.22, 93, 0], [0.53, 171, 0]];         // seconds late
const SIZE = [[0.25, 61, 0.65], [0.16, 149, 0.4]];     // around 1
const GROUP = [[0.68, 47, 2.1], [0.32, 23, -1.3]];
// Short crests ride in longer groups. Some sets fade to a gentle surge with
// too little energy to throw a lip.
const LULL = [-0.97, -0.09];             // of GROUP: from the weakest set to a full one
const WEAKEST = 0.56;
const BREAKS = [0.46, 0.91];             // sizes: from a surge to a full breaker

// ---- for the sound

function sines(list, n) {
    return list.reduce((sum, [amplitude, turns, phase]) =>
        sum + amplitude * Math.sin(turns * WAVE_ANGLE * n + phase), 0);
}

export function arrival(n) {
    return SURF_PERIOD * n + sines(DELAY, n);
}

export function waveSize(n) {
    return (1 + sines(SIZE, n)) * lerp(WEAKEST, 1, smoothstep(...LULL, sines(GROUP, n)));
}

export function breakPower(size) {
    return smoothstep(...BREAKS, size);
}

// How loud each part of the surf is now. Times are in seconds, distances
// in metres.
export function surfLevels(t) {
    const atSand = t - 0.8 / SURF_SPEED;
    let n = Math.round(atSand / SURF_PERIOD);
    if (atSand < arrival(n)) n--;
    // A short set can have a second crest breaking offshore before
    // the first one reaches the sand. Include both in the roar.
    let crash = 0;
    for (let i = 1; i <= 2; i++) {
        const next = waveSize(n + i);
        const sinceBreak = t - arrival(n + i) + (6 + 10 * next) / SURF_SPEED;
        if (sinceBreak > 0) {
            const onset = 1 - Math.exp(-sinceBreak / 0.25);
            crash = Math.max(crash, next * breakPower(next) * onset * (0.35 + 0.65 * Math.exp(-sinceBreak / 1.8)));
        }
    }
    // The last wave rushes up the sand, then slides back with a fizz.
    let size = waveSize(n);
    const sinceShore = atSand - arrival(n);
    // The last wave's roar dies away as it turns into the swash.
    crash = Math.max(crash, size * breakPower(size) * 0.35 * Math.exp(-sinceShore / 0.8));
    size *= 0.2 + 0.8 * breakPower(size);
    const swash = size * (1 - Math.exp(-sinceShore / 0.15)) * Math.exp(-sinceShore / 1.2);
    const fizz = size * Math.min(1, Math.max(0, (sinceShore - 0.8) / 0.8)) * Math.exp(-sinceShore / 2.5);
    return { crash, swash, fizz };
}

// ---- the same for the picture

function float(x) {
    return Number.isInteger(x) ? x.toFixed(1) : String(x);
}

function glslSines(list) {
    return list.map(([amplitude, turns, phase]) =>
        `${float(amplitude)} * sin(${float(turns)} * WAVE_ANGLE * n + ${float(phase)})`).join(' + ');
}

export const WAVE_CLOCK = /* glsl */ `
const float SURF_PERIOD = ${float(SURF_PERIOD)};
const float SURF_SPEED = ${float(SURF_SPEED)};
const float WAVE_CYCLE = ${float(WAVE_CYCLE)};
const float WAVE_ANGLE = 2.0 * PI / WAVE_CYCLE;

float arrival(float n) {
    return SURF_PERIOD * n + ${glslSines(DELAY)};
}

float waveSize(float n) {
    float group = ${glslSines(GROUP)};
    float size = 1.0 + ${glslSines(SIZE)};
    return size * mix(${float(WEAKEST)}, 1.0, smoothstep(${LULL.map(float).join(', ')}, group));
}

float breakPower(float size) {
    return smoothstep(${BREAKS.map(float).join(', ')}, size);
}
`;
