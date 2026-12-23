---
# Jekyll stamps the build into the imports below, so a browser never
# mixes modules from two versions of the site.
---
/*
 * Small pieces shared by the passes.
 *
 * Coordinates: the shaders work in "beach" coordinates (metres, x along the
 * beach, y up, z out to sea). three.js cameras look down -z, so in the
 * three.js scene the sea lies along -z: a beach point (x, y, z) is the
 * scene point (x, y, -z). toScene() and the GLSL toScene() convert.
 */
import * as THREE from 'three';

// Vertex shader for a full-screen pass (three.js supplies `position`).
export const VERTEX = /* glsl */ `
void main() {
    gl_Position = vec4(position.xy, 0.0, 1.0);
}
`;

// The same for GLSL 3 RawShaderMaterial passes with explicit inputs.
export const RAW_VERTEX = /* glsl */ `
in vec3 position;
void main() {
    gl_Position = vec4(position.xy, 0.0, 1.0);
}
`;

export const TO_SCENE = /* glsl */ `
vec3 toScene(vec3 beach) {
    return vec3(beach.x, beach.y, -beach.z);
}
`;

export function toScene(x, y, z, out) {
    return (out || new THREE.Vector3()).set(x, y, -z);
}

// One triangle that covers the whole viewport.
export function fullScreenTriangle() {
    const geometry = new THREE.BufferGeometry();
    geometry.setAttribute('position', new THREE.BufferAttribute(new Float32Array([-1, -1, 0, 3, -1, 0, -1, 3, 0]), 3));
    return geometry;
}

// The whole viewport, less a rectangle: four bands, above, below and either
// side of it. leaveOut takes the rectangle's edges as they are on screen,
// -1..1 from left to right and bottom to top; with none, nothing is left out.
export function screenWithHole() {
    const position = new THREE.BufferAttribute(new Float32Array(4 * 6 * 3), 3);
    const geometry = new THREE.BufferGeometry().setAttribute('position', position);
    function band(index, left, bottom, right, top) {
        [[left, bottom], [right, bottom], [right, top], [left, bottom], [right, top], [left, top]]
            .forEach(([x, y], i) => { position.setXYZ(index * 6 + i, x, y, 0); });
    }
    function leaveOut(left = 1, bottom = 1, right = 1, top = 1) {
        band(0, -1, -1, 1, bottom);
        band(1, -1, top, 1, 1);
        band(2, -1, bottom, left, top);
        band(3, right, bottom, 1, top);
        position.needsUpdate = true;
    }
    leaveOut();
    return { geometry, leaveOut };
}

// A full-screen pass: render(target) draws material over all of target
// (null for the canvas), or over the part of it that geometry covers.
export function fullScreenPass(renderer, material, geometry = fullScreenTriangle()) {
    const scene = new THREE.Scene();
    const quad = new THREE.Mesh(geometry, material);
    quad.frustumCulled = false;
    scene.add(quad);
    const camera = new THREE.Camera();
    return {
        material,
        scene,                    // for compiling its shader ahead of time
        render: function (target) {
            renderer.setRenderTarget(target);
            renderer.render(scene, camera);
        }
    };
}

// A full-screen ShaderMaterial (GLSL 3 with three.js's includes).
export function passMaterial(fragmentShader, uniforms) {
    return new THREE.ShaderMaterial({
        vertexShader: VERTEX,
        fragmentShader,
        uniforms,
        depthTest: false,
        depthWrite: false,
        toneMapped: false
    });
}

// A half-float colour target; with depth, it also keeps a float depth
// texture the camera passes can read.
export function hdrTarget(width, height, withDepth, count = 1) {
    const target = new THREE.WebGLRenderTarget(width, height, {
        count,
        type: THREE.HalfFloatType,
        minFilter: THREE.LinearFilter,
        magFilter: THREE.LinearFilter,
        wrapS: THREE.ClampToEdgeWrapping,
        wrapT: THREE.ClampToEdgeWrapping,
        depthBuffer: !!withDepth
    });
    if (withDepth) {
        target.depthTexture = new THREE.DepthTexture(width, height, THREE.FloatType);
        target.depthTexture.minFilter = THREE.NearestFilter;
        target.depthTexture.magFilter = THREE.NearestFilter;
    }
    return target;
}

// ---- small helpers shared by the beach

export function lerp(a, b, k) { return a + (b - a) * k; }
export function lerp3(a, b, k) { return [lerp(a[0], b[0], k), lerp(a[1], b[1], k), lerp(a[2], b[2], k)]; }
export function luma(c) { return 0.3 * c[0] + 0.6 * c[1] + 0.1 * c[2]; }
export function smoothstep(a, b, x) {
    const k = Math.min(1, Math.max(0, (x - a) / (b - a)));
    return k * k * (3 - 2 * k);
}

// The Halton low-discrepancy sequence: well-spread sub-pixel offsets.
export function halton(index, base) {
    let result = 0;
    let f = 1;
    while (index > 0) {
        f /= base;
        result += f * (index % base);
        index = Math.floor(index / base);
    }
    return result;
}

// Scene time follows the wall clock, so moving between pages doesn't restart
// the waves. It wraps hourly to stay precise as a 32-bit float.
export function clock() {
    return (Date.now() / 1000) % 3600;
}
