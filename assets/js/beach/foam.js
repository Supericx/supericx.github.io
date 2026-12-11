---
# Jekyll stamps the build into the imports below, so a browser never
# mixes modules from two versions of the site.
---
/*
 * Foam that lingers: a simulation on a grid laid over the surf zone, run
 * once per frame on the GPU between two textures.
 *
 * Each breaking wave's fresh whitewater feeds it. The bore carries the foam
 * towards the shore as it passes, the backwash drags it back out, a
 * longshore current and slow eddies stir it. It fades as real foam does:
 * thick whitewater collapses within a few seconds, and the thin lace it
 * leaves floats about for half a minute. The scene reads it back
 * (lingeringFoam) and draws it as lace on the water.
 */
import * as THREE from 'three';
import { COMMON, SURF } from './glsl.js?v={{ site.time | date: '%s' }}';
import { RAW_VERTEX, fullScreenPass, hdrTarget } from './util.js?v={{ site.time | date: '%s' }}';

// The patch of beach the simulation covers (x, z), in metres.
export const FOAM_MIN = [-40, 2];      // from the top of the swash
export const FOAM_SIZE = [80, 42];
const GRID = [256, 128];                 // about 0.3 m per cell

const UPDATE = /* glsl */ `
precision highp float;
uniform sampler2D uPrev;
uniform float uTime;
uniform float uDt;
uniform float uWind;
` + COMMON + SURF + /* glsl */ `
void main() {
    vec2 uv = gl_FragCoord.xy / vec2(${GRID[0].toFixed(1)}, ${GRID[1].toFixed(1)});
    vec2 size = vec2(${FOAM_SIZE[0].toFixed(1)}, ${FOAM_SIZE[1].toFixed(1)});
    vec2 p = vec2(${FOAM_MIN[0].toFixed(1)}, ${FOAM_MIN[1].toFixed(1)}) + uv * size;
    float fromShore = p.y - SHORE;

    float psi = surfPhase(p, uTime);
    float n = floor(psi);
    float since = fract(psi) * SURF_PERIOD;
    float brk = breakDistance(n, p.x);
    float broken = 1.0 - smoothstep(brk - 3.0, brk + 1.0, fromShore);

    // How the water moves (m/s; -z is towards the shore).
    float bore = broken * exp(-since / 1.0) * 1.2;   // a passing bore nudges foam a few metres in
    float backwash = 0.6 * (1.0 - smoothstep(-4.0, 10.0, fromShore)) * (1.0 - exp(-since / 2.0));
    vec2 velocity = vec2(0.2 + 0.3 * uWind, backwash - bore);
    velocity += 0.35 * vec2(gnoise(p * 0.15 + uTime * 0.05), gnoise(p * 0.15 - uTime * 0.05 + 9.0));

    // Carry last frame's foam along, fade it, and add what's breaking now.
    // Thick whitewater's big bubbles burst within seconds; the thin film
    // of small ones left behind lasts far longer.
    float prev = texture2D(uPrev, uv - velocity * uDt / size).r;
    float life = mix(30.0, 3.0, smoothstep(0.6, 1.0, prev));
    float carried = prev * exp(-uDt / life);
    float fresh = broken * mix(0.45, 1.0, breakStrength(n, p)) * exp(-since / 0.8);
    float foam = max(carried, fresh * 0.9);

    // The swash: as the water runs up the sand its front lays down uneven
    // patches of foam (not a band), which the drain leaves stranded on the
    // wet sand, stretched by the backwash, to burst over a few seconds.
    float line = waterLine(p.x, uTime);
    float advance = max(waterLine(p.x, uTime - 0.15) - line, 0.0) / 0.15;
    float patches = smoothstep(-0.05, 0.45, gnoise(p * 0.7 + vec2(n * 3.1, 0.0)) + 0.5 * gnoise(p * 2.3 + 5.0));
    float nearFront = (1.0 - smoothstep(0.0, 2.5, p.y - line)) * step(line, p.y);
    foam = max(foam, nearFront * smoothstep(0.2, 1.5, advance) * patches * mix(0.6, 1.0, gnoise(p * 0.3) + 0.5));
    if (p.y < line) foam *= exp(-uDt / mix(1.5, 5.0, patches));
    // Fade out at the edges of the patch.
    foam *= smoothstep(0.0, 0.03, uv.x) * smoothstep(1.0, 0.97, uv.x) * smoothstep(1.0, 0.92, uv.y);

    gl_FragColor = vec4(foam, 0.0, 0.0, 1.0);
}
`;

export function createFoam(renderer, uniforms) {
    var targets = [hdrTarget(GRID[0], GRID[1]), hdrTarget(GRID[0], GRID[1])];
    var current = 0;

    var pass = fullScreenPass(renderer, new THREE.RawShaderMaterial({
        vertexShader: RAW_VERTEX,
        fragmentShader: UPDATE,
        uniforms: {
            uPrev: { value: targets[1].texture },
            uTime: uniforms.uTime,
            uDt: { value: 0 },
            uWind: uniforms.uWind
        },
        depthTest: false,
        depthWrite: false
    }));
    var material = pass.material;

    return {
        scene: pass.scene,
        texture: function () {
            return targets[current].texture;
        },
        update: function (dt) {
            var next = 1 - current;
            material.uniforms.uPrev.value = targets[current].texture;
            material.uniforms.uDt.value = Math.min(dt, 0.1);
            pass.render(targets[next]);
            current = next;
        }
    };
}
