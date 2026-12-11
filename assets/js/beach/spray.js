---
# Jekyll stamps the build into the imports below, so a browser never
# mixes modules from two versions of the site.
---
/*
 * Spray: droplets thrown off the breaking waves.
 *
 * Each droplet has its own spot along the beach. When the wave there breaks
 * (the same clock as the scene, so they agree), the droplet is thrown up
 * and back off the crest by the wind, slowed by the air and pulled down
 * again, spreading into mist as it fades. Its position is worked out from
 * the time alone, so nothing has to be stored between frames.
 */
import * as THREE from 'three';
import { COMMON, SURF } from './glsl.js?v={{ site.time | date: '%s' }}';
import { PROJECT } from './util.js?v={{ site.time | date: '%s' }}';

const COUNT = 24000;
const WIDTH = 56;                        // metres of beach, centred ahead

const VERTEX = /* glsl */ `
precision highp float;
attribute vec3 position;                 // unused: everything comes from seed
attribute vec4 seed;
uniform vec2 uRes;
uniform vec2 uLook;
uniform float uTime;
uniform float uWind;
uniform float uRain;
uniform float uFog;
uniform vec3 uSunDir;
uniform vec3 uSunCol;
uniform vec3 uLight;                     // the sky's light on white droplets
uniform vec3 uFogColor;
uniform float uAmount;                   // 0 hides the spray
varying vec3 vColor;
varying float vAlpha;
` + COMMON + SURF + PROJECT + /* glsl */ `
const float LIFE = 2.4;                  // seconds a droplet stays visible

void hide() {
    gl_Position = vec4(2.0, 2.0, 2.0, 1.0);
    gl_PointSize = 0.0;
    vAlpha = 0.0;
}

void main() {
    float x = (seed.x - 0.5) * ${WIDTH.toFixed(1)};
    float offset = surfOffset(x);
    float delay = seed.y * 0.8;          // spray keeps coming off the bore for a while

    // Of the waves around now, the one whose break this droplet belongs to.
    float base = floor((uTime * SURF_SPEED + offset + 16.0) / SURF_LENGTH);
    float age = -1.0;
    float n = 0.0;
    float brk = 0.0;
    for (int k = -1; k <= 1; k++) {
        float wave = base + float(k);
        float b = breakDistance(wave, x);
        // The moment its crest reached the break point.
        float broke = (SURF_LENGTH * wave - b - offset) / SURF_SPEED;
        float a = uTime - broke - delay;
        if (a >= 0.0 && a < LIFE) {
            age = a;
            n = wave;
            brk = b;
        }
    }
    float size = waveSize(n);
    float strength = breakStrength(n, vec2(x, SHORE + brk));
    if (age < 0.0 || seed.z > strength * size * 0.8 * uAmount) {
        hide();
        return;
    }

    // Thrown up and back off the crest, slowed by the air, falling again.
    float sideways = seed.w - 0.5;
    vec3 start = vec3(x + sideways * 0.8, SEA_LEVEL + 0.45 * size, SHORE + brk - SURF_SPEED * delay);
    vec3 velocity = vec3(sideways * 0.9,
                         (1.6 + 3.2 * fract(seed.z * 7.31)) * size,
                         0.6 + 2.6 * uWind + 1.2 * fract(seed.y * 13.7));
    float drag = 1.5;
    vec3 p = start + velocity * (1.0 - exp(-drag * age)) / drag;
    p.y -= 2.0 * age * age;
    if (p.y < SEA_LEVEL) {
        hide();
        return;
    }

    float depth;
    gl_Position = project(p, depth);
    float life = age / LIFE;
    // Fine droplets that spread into mist; many faint ones blend into a plume.
    gl_PointSize = max(1.5, mix(0.05, 0.4, life) * uRes.y * 1.5 / max(depth, 0.5));
    vAlpha = (1.0 - life) * (1.0 - life) * smoothstep(0.0, 0.1, age) * 0.11;

    // Sky light, and the sun shining through the droplets towards the eye.
    vec3 view = normalize(p - vec3(0.0, CAM_HEIGHT, 0.0));
    float through = pow(max(dot(view, uSunDir), 0.0), 5.0) * smoothstep(-0.03, 0.04, uSunDir.y);
    vColor = uLight + uSunCol * 1.4 * through;
    vColor = mix(vColor, uFogColor, 1.0 - exp(-depth * (uFog * 0.03 + uRain * 0.006)));
}
`;

const FRAGMENT = /* glsl */ `
precision highp float;
varying vec3 vColor;
varying float vAlpha;
void main() {
    vec2 c = gl_PointCoord * 2.0 - 1.0;
    float r = dot(c, c);
    if (r > 1.0) discard;
    float a = exp(-r * 4.0) * vAlpha;      // soft all the way out
    // Premultiplied; the target's alpha (distance) is left alone.
    gl_FragColor = vec4(vColor * a, a);
}
`;

export function createSpray(uniforms) {
    var seeds = new Float32Array(COUNT * 4);
    for (var i = 0; i < seeds.length; i++) seeds[i] = Math.random();
    var geometry = new THREE.BufferGeometry();
    geometry.setAttribute('position', new THREE.BufferAttribute(new Float32Array(COUNT * 3), 3));
    geometry.setAttribute('seed', new THREE.BufferAttribute(seeds, 4));

    var material = new THREE.RawShaderMaterial({
        vertexShader: VERTEX,
        fragmentShader: FRAGMENT,
        uniforms: uniforms,
        transparent: true,
        depthTest: false,
        depthWrite: false,
        blending: THREE.CustomBlending,
        blendSrc: THREE.OneFactor,
        blendDst: THREE.OneMinusSrcAlphaFactor,
        blendSrcAlpha: THREE.ZeroFactor,
        blendDstAlpha: THREE.OneFactor
    });
    var points = new THREE.Points(geometry, material);
    points.frustumCulled = false;
    return points;
}
