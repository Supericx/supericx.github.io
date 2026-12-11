---
# Jekyll stamps the build into the imports below, so a browser never
# mixes modules from two versions of the site.
---
/*
 * Gulls: a few birds circling out over the surf.
 *
 * Each is a handful of triangles: a body and two wings that bend at the
 * elbow, white underneath with dark tips. They glide most of the time and
 * break into short bursts of flapping; they bank into their turns. They are
 * lit by the same sun and sky as the scene, fade into haze and fog, stay
 * away at night and mostly in rain. Like the spray, where each bird is
 * comes from the time alone.
 */
import * as THREE from 'three';
import { COMMON } from './glsl.js?v={{ site.time | date: '%s' }}';
import { PROJECT } from './util.js?v={{ site.time | date: '%s' }}';

const COUNT = 6;

const VERTEX = /* glsl */ `
precision highp float;
attribute vec3 position;                 // the bird at rest, wings flat; x across, z forward
attribute float part;                    // 0 body, 1 inner wing, 2 elbow, 3 wing tip
attribute float shade;                   // 1 white feathers, 0 the dark tips
attribute vec4 path;                     // centre x, centre z, radius, height
attribute vec4 motion;                   // turn rate (rad/s), phase, flap phase, size
uniform vec2 uRes;
uniform vec2 uLook;
uniform float uTime;
uniform float uFog;
uniform float uRain;
uniform float uPresent;                  // 0..1: how many gulls are out
uniform vec3 uSunDir;
uniform vec3 uSunCol;
uniform vec3 uAmbient;
uniform vec3 uHorizon;
uniform vec3 uFogColor;
varying vec3 vColor;
varying float vDepth;
` + COMMON + PROJECT + /* glsl */ `
const float SHOULDER = 0.08;
const float ELBOW = 0.35;

// Rotate a point about the forward (z) axis through a hinge at x = hinge.
vec3 hingeUp(vec3 p, float hinge, float angle) {
    float d = p.x - hinge;
    return vec3(hinge + d * cos(angle), p.y + d * sin(angle), p.z);
}

void main() {
    if (fract(motion.y * 3.7) > uPresent) {
        gl_Position = vec4(2.0, 2.0, 2.0, 1.0);
        return;
    }
    float t = uTime;

    // Wings: mostly gliding (inner raised, outer drooping a little), with
    // bursts of flapping now and then.
    float flapping = smoothstep(0.55, 0.85, sin(t * 0.23 + motion.z));
    float beat = sin(t * 17.0 + motion.z * 5.0);
    float inner = 0.14 + flapping * 0.55 * beat;
    float outer = -0.2 + flapping * 0.35 * beat;

    vec3 p = position;
    float side = sign(p.x);
    p.x = abs(p.x);
    if (part > 2.5) {
        vec3 elbow = hingeUp(vec3(ELBOW, 0.0, p.z), SHOULDER, inner);
        float d = p.x - ELBOW;
        p = vec3(elbow.x + d * cos(inner + outer), elbow.y + d * sin(inner + outer), p.z);
    } else if (part > 0.5) {
        p = hingeUp(p, SHOULDER, inner);
    }
    p.x *= side;
    p *= motion.w;

    // Flying in a circle, banked into the turn, bobbing gently.
    float angle = motion.y + motion.x * t;
    vec3 centre = vec3(path.x, path.w + 0.8 * sin(t * 0.31 + motion.y), path.y);
    vec3 where = centre + vec3(cos(angle), 0.0, sin(angle)) * path.z;
    vec3 forward = normalize(vec3(-sin(angle), 0.0, cos(angle)) * sign(motion.x));
    // (x right, y up, z ahead: the bird's right is up × forward.)
    vec3 right = normalize(cross(vec3(0.0, 1.0, 0.0), forward));
    // Circling one way the centre is on the bird's left, the other way on
    // its right; it rolls towards the centre.
    float bank = -0.35 * sign(motion.x);
    vec3 up = vec3(0.0, 1.0, 0.0) * cos(bank) + right * sin(bank);
    right = normalize(cross(up, forward));
    vec3 world = where + right * p.x + up * p.y + forward * p.z;

    float depth;
    gl_Position = project(world, depth);
    vDepth = length(world - vec3(0.0, CAM_HEIGHT, 0.0));

    // Seen from below, a gull's white underside is in its own shadow, lit
    // only by the sky and the bright sea, so against the sky it reads as a
    // soft grey shape; the sun glows through the thin wings when it's
    // behind them, and the tips stay dark.
    vec3 albedo = mix(vec3(0.06, 0.06, 0.07), vec3(0.8, 0.81, 0.83), shade);
    float through = pow(max(dot(normalize(world - vec3(0.0, CAM_HEIGHT, 0.0)), uSunDir), 0.0), 4.0);
    vec3 light = uAmbient * 0.9 + uSunCol * (0.04 + 0.45 * through) * smoothstep(-0.03, 0.04, uSunDir.y);
    vColor = albedo * light;
    // Haze and fog, as in the scene.
    vColor = mix(vColor, uHorizon * 0.75, 1.0 - exp(-vDepth * 0.0006));
    vColor = mix(vColor, uFogColor, 1.0 - exp(-vDepth * (uFog * 0.03 + uRain * 0.006)));
}
`;

const FRAGMENT = /* glsl */ `
precision highp float;
varying vec3 vColor;
varying float vDepth;
void main() {
    gl_FragColor = vec4(vColor, vDepth);
}
`;

// One gull: body and two wings, in metres (wingspan about 1.25 m).
function gullGeometry() {
    var positions = [];
    var parts = [];
    var shades = [];
    function vertex(x, y, z, part, shade) {
        positions.push(x, y, z);
        parts.push(part);
        shades.push(shade);
    }
    function triangle(a, b, c) {
        vertex.apply(null, a);
        vertex.apply(null, b);
        vertex.apply(null, c);
    }
    // Body: nose, tail, and a little width.
    var nose = [0, 0, 0.3, 0, 1];
    var tail = [0, 0, -0.3, 0, 1];
    triangle(nose, [0.06, 0, 0, 0, 1], tail);
    triangle(nose, tail, [-0.06, 0, 0, 0, 1]);
    triangle(nose, [0, 0.05, 0, 0, 1], tail);
    // Wings, mirrored.
    [1, -1].forEach(function (s) {
        var shoulderFront = [0.08 * s, 0, 0.1, 1, 1];
        var shoulderBack = [0.08 * s, 0, -0.12, 1, 1];
        var elbowFront = [0.35 * s, 0, 0.12, 2, 1];
        var elbowBack = [0.33 * s, 0, -0.1, 2, 1];
        var tip = [0.62 * s, 0, -0.12, 3, 0];
        triangle(shoulderFront, elbowFront, shoulderBack);
        triangle(shoulderBack, elbowFront, elbowBack);
        triangle(elbowFront, tip, elbowBack);
    });

    var geometry = new THREE.InstancedBufferGeometry();
    geometry.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
    geometry.setAttribute('part', new THREE.Float32BufferAttribute(parts, 1));
    geometry.setAttribute('shade', new THREE.Float32BufferAttribute(shades, 1));

    // Where each gull flies: circles out over the surf, at different heights.
    var paths = [];
    var motions = [];
    for (var i = 0; i < COUNT; i++) {
        var random = function () { return Math.random(); };
        var radius = 6 + 10 * random();
        paths.push(-22 + 44 * random(), 16 + 26 * random(), radius, 4 + 8 * random());
        var speed = (5 + 3 * random()) / radius * (random() < 0.5 ? -1 : 1);
        motions.push(speed, random() * 6.283, random() * 6.283, 0.9 + 0.25 * random());
    }
    geometry.setAttribute('path', new THREE.InstancedBufferAttribute(new Float32Array(paths), 4));
    geometry.setAttribute('motion', new THREE.InstancedBufferAttribute(new Float32Array(motions), 4));
    geometry.instanceCount = COUNT;
    return geometry;
}

export function createGulls(uniforms) {
    var material = new THREE.RawShaderMaterial({
        vertexShader: VERTEX,
        fragmentShader: FRAGMENT,
        uniforms: uniforms,
        side: THREE.DoubleSide,
        depthTest: false,
        depthWrite: false,
        blending: THREE.NoBlending
    });
    var mesh = new THREE.Mesh(gullGeometry(), material);
    mesh.frustumCulled = false;
    return mesh;
}
