---
# Jekyll stamps the build into the imports below, so a browser never
# mixes modules from two versions of the site.
---
/*
 * When each wave comes in and how big it is, straight ahead of the camera:
 * kept once, for the picture (WAVE_CLOCK, the GLSL at the head of glsl/surf.js)
 * and for the sound (surf-sound.js, the functions below).
 *
 * Waves are numbered from the start of the hour. Slow sines over the wave
 * number make them uneven without any state to keep, and wrap with the clock.
 */
import { lerp, smoothstep } from './util.js?v={{ site.time | date: "%s" }}';

export const SURF_PERIOD = 9;            // mean interval, seconds
export const SURF_SPEED = 3;             // towards the shore, metres per second
const WAVE_CYCLE = 400;                  // waves in an hour, when the clock wraps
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
