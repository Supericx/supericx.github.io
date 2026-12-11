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
 * thick whitewater collapses within a few seconds and the remaining
 * patches drift between breakers. The scene samples the resulting density
 * through lingeringFoam and resolves the bubbles at screen resolution.
 */
import * as THREE from 'three';
import { COMMON, SURF } from './glsl.js?v={{ site.time | date: '%s' }}';
import { RAW_VERTEX, fullScreenPass, hdrTarget } from './util.js?v={{ site.time | date: '%s' }}';

// The patch of beach the simulation covers (x, z), in metres.
export const FOAM_MIN = [-40, 2];      // from the top of the swash
export const FOAM_SIZE = [80, 42];
const GRID = [384, 256];                 // 21 cm along the shore, 16 cm across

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

    Swash wash = swashAt(p.x, uTime);
    if (p.y < wash.line) {
        gl_FragColor = vec4(0.0);
        return;
    }
    Waves waves = wavesAt(p, uTime);
    Breaker wave = breakerAt(p, uTime, waves, wash);
    // Transport floats with the incoming breaker, then reverse the
    // current with the draining sheet. Slow lateral eddies pinch the wake
    // into pockets instead of drawing another line at the water's edge.
    float shallow = 1.0 - smoothstep(-0.5, 6.0, fromShore);
    float run = wash.velocity * shallow;
    float bore = min(1.0, wave.foam) * (wave.wave == wash.wave ? 1.0 - shallow : 1.0);
    vec2 velocity = vec2(0.12 + 0.26 * uWind, mix(run, -2.15, bore));
    vec2 eddy = vec2(gnoise(p * 0.52 + uTime * 0.17), gnoise(p * 0.43 - uTime * 0.14 + 9.0));
    velocity += (0.32 + 0.6 * bore + 0.4 * shallow) * eddy;

    float prev = texture2D(uPrev, uv - velocity * uDt / size).r;
    float life = mix(6.8, 1.9, smoothstep(0.29, 0.88, prev)) * (1.0 - 0.36 * shallow);
    float carried = prev * exp(-uDt / life);
    float foam = max(carried, min(1.0, wave.foam) * (0.79 + 0.29 * eddy.x));
    foam *= smoothstep(0.0, 0.03, uv.x) * (1.0 - smoothstep(0.97, 1.0, uv.x))
        * (1.0 - smoothstep(0.92, 1.0, uv.y));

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
