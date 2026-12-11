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
        scene: scene,                    // for compiling its shader ahead of time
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
        fragmentShader: fragmentShader,
        uniforms: uniforms,
        depthTest: false,
        depthWrite: false,
        toneMapped: false
    });
}

// A half-float colour target; with depth, it also keeps a float depth
// texture the camera passes can read.
export function hdrTarget(width, height, withDepth, count = 1) {
    var target = new THREE.WebGLRenderTarget(width, height, {
        count: count,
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
