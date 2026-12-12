---
# Jekyll stamps the build into the imports below, so a browser never
# mixes modules from two versions of the site.
---
/*
 * The scene pass: one full-screen shader that ray-traces the sky, sea, surf
 * and sand. Its rays come from the three.js camera (so the camera's
 * sub-pixel jitter for anti-aliasing reaches them too), it writes linear HDR
 * light to a half-float target, and it writes each pixel's true depth, so
 * the gulls, spray and rain drawn afterwards are hidden behind a nearer
 * wave and the camera passes know how far away everything is.
 */
import * as THREE from 'three';
import { COMMON } from './glsl/common.js?v={{ site.time | date: "%s" }}';
import { SKY } from './glsl/sky.js?v={{ site.time | date: "%s" }}';
import { SURF } from './glsl/surf.js?v={{ site.time | date: "%s" }}';
import { SHADING } from './glsl/shading.js?v={{ site.time | date: "%s" }}';
import { VERTEX, TO_SCENE } from './util.js?v={{ site.time | date: "%s" }}';

const HEADER = /* glsl */ `
uniform vec2 uRes;
uniform float uTime;
uniform vec3 uSunDir;
uniform vec3 uSunCol;
uniform vec3 uZenith;
uniform vec3 uHorizon;
uniform float uStars;
// Weather, each 0..1 (main.js has already dimmed and greyed the light for it).
uniform float uCloud;             // cloud cover: 0.35 is a few clouds, 1 overcast
uniform float uRain;
uniform float uFog;
uniform float uWind;
uniform sampler2D uFoamMap;       // surface and transport grid, from foam.js
uniform sampler2D uFlowMap;       // drift, return current and local agitation
// The camera (three.js), including this frame's jitter.
uniform mat4 uProjectionInverse;
uniform mat4 uCameraWorld;
uniform mat4 uViewProjection;
`;

const MAIN = /* glsl */ `
void main() {
    // This pixel's ray, from the three.js camera, in beach coordinates.
    vec2 ndc = gl_FragCoord.xy / uRes * 2.0 - 1.0;
    vec4 view = uProjectionInverse * vec4(ndc, 1.0, 1.0);
    vec3 dir = (uCameraWorld * vec4(normalize(view.xyz / view.w), 0.0)).xyz;
    vec3 rd = normalize(vec3(dir.x, dir.y, -dir.z));
    vec3 ro = vec3(0.0, CAM_HEIGHT, 0.0);
    float t = uTime;

    vec3 col;
    float dist = -1.0;                   // the sky: nothing to hit
    if (rd.y >= 0.0) {
        col = sky(rd, true);
    } else {
        dist = marchBeach(ro, rd);
        vec3 hit = ro + rd * dist;
        col = shadeBeach(hit, rd, dist, t);
        if (hit.z > SHORE) {
            vec4 mist = spray(ro, rd, dist, t);
            col = mix(col, mist.rgb, mist.a);
        }
        // Aerial haze, a little darker than the sky so the horizon stays crisp.
        col = mix(col, uHorizon * 0.75, 1.0 - exp(-dist * 0.0006));
        // Fog, and the grey veil of heavy rain.
        col = mix(col, fogColor(), 1.0 - exp(-dist * (uFog * 0.03 + uRain * 0.006)));
    }

    // The air around the sun or moon glows; the camera's bloom (post.js)
    // spreads the brightest light further.
    float toSun = max(dot(rd, uSunDir), 0.0);
    float shining = sunAboveHorizon() * (1.0 - 0.85 * uFog) * (1.0 - 0.8 * uCloud * uCloud);
    col += uSunCol * shining * (0.06 * pow(toSun, 60.0) + 0.02 * pow(toSun, 8.0));

    gl_FragColor = vec4(max(col, 0.0), 1.0);

    // True depth, so later geometry is hidden behind nearer water.
    if (dist < 0.0) {
        gl_FragDepth = 1.0;
    } else {
        vec4 clip = uViewProjection * vec4(toScene(ro + rd * dist), 1.0);
        gl_FragDepth = clamp(clip.z / clip.w * 0.5 + 0.5, 0.0, 1.0);
    }
}
`;

export function createScenePass(uniforms) {
    return new THREE.ShaderMaterial({
        vertexShader: VERTEX,
        fragmentShader: HEADER + COMMON + TO_SCENE + SKY + SURF + SHADING + MAIN,
        uniforms,
        // Always drawn, and it writes the depth everything else is tested against.
        depthTest: true,
        depthFunc: THREE.AlwaysDepth,
        depthWrite: true,
        toneMapped: false
    });
}
