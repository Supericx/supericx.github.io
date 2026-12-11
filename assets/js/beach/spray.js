---
# Jekyll stamps the build into the imports below, so a browser never
# mixes modules from two versions of the site.
---
/*
 * Spray: droplets thrown off the breaking waves.
 *
 * Each droplet has its own spot along the beach. When the wave there breaks
 * (the same clock as the scene, so they agree), the droplet is thrown off
 * the lip, forward with the plunging water or up and back on the wind, and
 * falls back under full gravity within a second or so, as seawater does. Its position is worked out from
 * the time alone, so nothing has to be stored between frames. They are
 * placed with the three.js camera and depth-tested against the water, so a
 * nearer wave hides the spray behind it.
 */
import * as THREE from 'three';
import { COMMON, SURF } from './glsl.js?v={{ site.time | date: '%s' }}';
import { TO_SCENE } from './util.js?v={{ site.time | date: '%s' }}';

const COUNT = 24000;
const WIDTH = 56;                        // metres of beach, centred ahead

const VERTEX = /* glsl */ `
attribute vec4 seed;                     // everything comes from this (position is unused)
uniform vec2 uRes;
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
` + COMMON + SURF + TO_SCENE + /* glsl */ `
const float LIFE = 1.2;                  // seawater is heavy: thrown up, it is down again within a second or so

void hide() {
    gl_Position = vec4(2.0, 2.0, 2.0, 1.0);
    gl_PointSize = 0.0;
    vAlpha = 0.0;
}

void main() {
    float x = (seed.x - 0.5) * ${WIDTH.toFixed(1)};
    float delay = seed.y * 0.6;          // spray keeps coming off the lip as the wave pours over

    // Of the waves around now, the one whose break this droplet belongs to.
    float base = floor((uTime + 16.0 / SURF_SPEED) / SURF_PERIOD);
    float age = -1.0;
    float n = 0.0;
    float brk = 0.0;
    for (int k = -1; k <= 1; k++) {
        float wave = base + float(k);
        float b = breakDistance(wave, x);
        // The moment its crest reached the break point.
        float broke = arrival(wave, x) - b / SURF_SPEED;
        float a = uTime - broke - delay;
        if (a >= 0.0 && a < LIFE) {
            age = a;
            n = wave;
            brk = b;
        }
    }
    if (age < 0.0) { hide(); return; }
    float size = waveSize(n);
    float strength = 0.26 + 0.74 * breakStrength(n, vec2(x, SHORE + brk));
    if (seed.z > strength * size * 0.8 * uAmount) {
        hide();
        return;
    }

    // Thrown off the lip, some forward with the plunging water and some up
    // and back on the wind, then pulled straight back down: real droplets
    // fall under full gravity, with only a little air drag.
    float sideways = seed.w - 0.5;
    float back = fract(seed.y * 13.7);
    vec2 lip = vec2(x + sideways * 0.32, SHORE + brk - SURF_SPEED * delay + 0.48);
    vec3 start = vec3(lip.x, SEA_LEVEL + surfHeight(lip, uTime - age), lip.y);
    vec3 velocity = vec3(sideways * 0.7,
                         (1.2 + 1.8 * fract(seed.z * 7.31)) * size,
                         mix(-3.4, 0.6 + 2.2 * uWind, back));
    float drag = 0.6;
    vec3 p = start + velocity * (1.0 - exp(-drag * age)) / drag;
    p.y -= 4.9 * age * age;
    if (p.y < SEA_LEVEL) {
        hide();
        return;
    }

    vec4 viewPosition = viewMatrix * vec4(toScene(p), 1.0);
    gl_Position = projectionMatrix * viewPosition;
    float depth = -viewPosition.z;
    float life = age / LIFE;
    // Small droplets that stay small; many faint ones read as a burst of spray.
    gl_PointSize = max(1.2, mix(0.04, 0.09, life) * uRes.y * 0.5 * projectionMatrix[1][1] / max(depth, 0.5));
    vAlpha = (1.0 - life) * smoothstep(0.0, 0.05, age) * 0.2;

    // Sky light, and the sun shining through the droplets towards the eye.
    vec3 view = normalize(p - vec3(0.0, CAM_HEIGHT, 0.0));
    float through = pow(max(dot(view, uSunDir), 0.0), 5.0) * smoothstep(-0.03, 0.04, uSunDir.y);
    vColor = uLight + uSunCol * 1.4 * through;
    vColor = mix(vColor, uFogColor, 1.0 - exp(-depth * (uFog * 0.03 + uRain * 0.006)));
}
`;

const FRAGMENT = /* glsl */ `
varying vec3 vColor;
varying float vAlpha;
void main() {
    vec2 c = gl_PointCoord * 2.0 - 1.0;
    float r = dot(c, c);
    if (r > 1.0) discard;
    float a = exp(-r * 4.0) * vAlpha;      // soft all the way out
    // Premultiplied; the target's alpha is left alone.
    gl_FragColor = vec4(vColor * a, a);
}
`;

export function createSpray(uniforms) {
    var seeds = new Float32Array(COUNT * 4);
    for (var i = 0; i < seeds.length; i++) seeds[i] = Math.random();
    var geometry = new THREE.BufferGeometry();
    geometry.setAttribute('position', new THREE.BufferAttribute(new Float32Array(COUNT * 3), 3));
    geometry.setAttribute('seed', new THREE.BufferAttribute(seeds, 4));

    var material = new THREE.ShaderMaterial({
        vertexShader: VERTEX,
        fragmentShader: FRAGMENT,
        uniforms: uniforms,
        transparent: true,
        depthTest: true,
        depthWrite: false,
        toneMapped: false,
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
