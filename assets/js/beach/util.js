---
# Jekyll stamps the build into the imports below, so a browser never
# mixes modules from two versions of the site.
---
/*
 * Small pieces shared by the passes.
 */
import * as THREE from 'three';

// Vertex shader for a full-screen pass.
export const VERTEX = /* glsl */ `
attribute vec3 position;
void main() {
    gl_Position = vec4(position.xy, 0.0, 1.0);
}
`;

// The scene shader's camera, for things drawn as geometry (spray, gulls):
// a world point (x along the beach, y up, z out to sea) to clip space, with
// the same eye, turn and focal length (1.5) as its rays. depth is the
// distance along the view.
export const PROJECT = /* glsl */ `
vec4 project(vec3 p, out float depth) {
    vec3 q = p - vec3(0.0, CAM_HEIGHT, 0.0);
    float c = cos(uLook.x);
    float s = sin(uLook.x);
    q = vec3(q.x * c - q.z * s, q.y, q.z * c + q.x * s);
    c = cos(PITCH + uLook.y);
    s = sin(PITCH + uLook.y);
    q = vec3(q.x, q.y * c + q.z * s, q.z * c - q.y * s);
    depth = q.z;
    vec2 ndc = q.xy * 1.5 / max(q.z, 1e-3) * vec2(2.0 * uRes.y / uRes.x, 2.0);
    // Nothing is drawn behind the eye.
    if (q.z < 0.2) return vec4(2.0, 2.0, 2.0, 1.0);
    return vec4(ndc, 0.0, 1.0);
}
`;

// One triangle that covers the whole viewport.
export function fullScreenTriangle() {
    var geometry = new THREE.BufferGeometry();
    geometry.setAttribute('position', new THREE.BufferAttribute(new Float32Array([-1, -1, 0, 3, -1, 0, -1, 3, 0]), 3));
    return geometry;
}

// A full-screen pass: render(target) draws material over all of target
// (null for the canvas).
export function fullScreenPass(renderer, material) {
    var scene = new THREE.Scene();
    var quad = new THREE.Mesh(fullScreenTriangle(), material);
    quad.frustumCulled = false;
    scene.add(quad);
    var camera = new THREE.Camera();
    return {
        material: material,
        render: function (target) {
            renderer.setRenderTarget(target);
            renderer.render(scene, camera);
        }
    };
}

// A half-float colour target with no depth buffer.
export function hdrTarget(width, height) {
    return new THREE.WebGLRenderTarget(width, height, {
        type: THREE.HalfFloatType,
        minFilter: THREE.LinearFilter,
        magFilter: THREE.LinearFilter,
        wrapS: THREE.ClampToEdgeWrapping,
        wrapT: THREE.ClampToEdgeWrapping,
        depthBuffer: false
    });
}
