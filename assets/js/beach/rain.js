---
# Jekyll stamps the build into the imports below, so a browser never
# mixes modules from two versions of the site.
---
/*
 * Rain: drops falling through a box of air in front of the camera, drawn
 * as short streaks along their fall (what a film shutter catches), slanted
 * by the wind, lit by the sky and fading into the fog. Each drop's place
 * comes from the time alone; they are depth-tested, so the sea hides drops
 * beyond it. How many fall follows the weather (uRain). Rain is drawn into
 * its own layer and laid over the picture after anti-aliasing (post.js),
 * which would otherwise average thin, fast streaks away.
 */
import * as THREE from 'three';
import { COMMON } from './glsl/common.js?v={{ site.time | date: "%s" }}';
import { TO_SCENE } from './util.js?v={{ site.time | date: "%s" }}';

const COUNT = 12000;
// The box of air, in beach coordinates (metres): x, y and z from, z to sea.
const LOW = [-24, -0.4, 0.6];
const SIZE = [48, 14, 40];

const VERTEX = /* glsl */ `
attribute vec4 seed;
attribute float tail;                    // 0 at the drop, 1 at the end of its streak
uniform float uTime;
uniform float uRain;
uniform float uWind;
uniform float uFog;
uniform vec3 uAmbient;
uniform vec3 uFogColor;
varying vec3 vColor;
varying float vAlpha;
` + COMMON + TO_SCENE + /* glsl */ `
void main() {
    vec3 low = vec3(${LOW.join(', ')});
    vec3 size = vec3(${SIZE.join('.0, ')}.0);
    // Falling at about 8 m/s, blown sideways by the wind.
    vec3 velocity = vec3(2.5 * uWind, -7.0 - 2.0 * seed.w, 0.4 * uWind);
    vec3 p = low + fract(seed.xyz + velocity * uTime / size) * size;
    // The streak: where the drop was a fifteenth of a second ago.
    p -= velocity * 0.066 * tail;
    vec4 viewPosition = viewMatrix * vec4(toScene(p), 1.0);
    gl_Position = projectionMatrix * viewPosition;
    float dist = -viewPosition.z;
    // Only as many drops as the weather calls for; none below the water.
    float falling = step(seed.w, uRain) * step(SEA_LEVEL, p.y);
    vColor = mix(uAmbient * 2.4, uFogColor, 1.0 - exp(-dist * (uFog * 0.03 + uRain * 0.006)));
    vAlpha = falling * mix(0.7, 0.15, smoothstep(2.0, 30.0, dist)) * mix(1.0, 0.25, tail);
}
`;

const FRAGMENT = /* glsl */ `
varying vec3 vColor;
varying float vAlpha;
void main() {
    gl_FragColor = vec4(vColor * vAlpha, vAlpha);
}
`;

export function createRain(uniforms) {
    const seeds = new Float32Array(COUNT * 2 * 4);
    const tails = new Float32Array(COUNT * 2);
    for (let i = 0; i < COUNT; i++) {
        const s = [Math.random(), Math.random(), Math.random(), Math.random()];
        for (let end = 0; end < 2; end++) {
            seeds.set(s, (i * 2 + end) * 4);
            tails[i * 2 + end] = end;
        }
    }
    const geometry = new THREE.BufferGeometry();
    geometry.setAttribute('position', new THREE.BufferAttribute(new Float32Array(COUNT * 2 * 3), 3));
    geometry.setAttribute('seed', new THREE.BufferAttribute(seeds, 4));
    geometry.setAttribute('tail', new THREE.BufferAttribute(tails, 1));

    const material = new THREE.ShaderMaterial({
        vertexShader: VERTEX,
        fragmentShader: FRAGMENT,
        uniforms,
        transparent: true,
        depthTest: true,
        depthWrite: false,
        toneMapped: false,
        blending: THREE.CustomBlending,
        blendSrc: THREE.OneFactor,
        blendDst: THREE.OneMinusSrcAlphaFactor
    });
    const lines = new THREE.LineSegments(geometry, material);
    lines.frustumCulled = false;
    return lines;
}
