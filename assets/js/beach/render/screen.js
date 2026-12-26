import * as THREE from 'three';

// three.js supplies position for ShaderMaterial. The foam simulation uses
// RawShaderMaterial for multiple outputs and declares its own inputs.
export const VERTEX = /* glsl */ `
void main() {
    gl_Position = vec4(position.xy, 0.0, 1.0);
}
`;

function fullScreenTriangle() {
    const geometry = new THREE.BufferGeometry();
    const corners = new Float32Array([-1, -1, 0, 3, -1, 0, -1, 3, 0]);
    return geometry.setAttribute('position', new THREE.BufferAttribute(corners, 3));
}

// The sea, temporal smoothing and lens passes share one mesh. Four bands
// cover the viewport around the opaque part of the sheet. Inset the cutout
// for the rounded corners, lens blur and a little room to scroll.
const INSET_X = 8;
const INSET_Y = 64;
const clip = n => Math.min(1, Math.max(-1, n));

export function createScreenMask() {
    const position = new THREE.BufferAttribute(new Float32Array(4 * 6 * 3), 3);
    const geometry = new THREE.BufferGeometry().setAttribute('position', position);
    let lastLeft, lastBottom, lastRight, lastTop;

    // Write directly into the attribute so scrolling allocates no vertices.
    function band(start, left, bottom, right, top) {
        position.setXY(start, left, bottom);
        position.setXY(start + 1, right, bottom);
        position.setXY(start + 2, right, top);
        position.setXY(start + 3, left, bottom);
        position.setXY(start + 4, right, top);
        position.setXY(start + 5, left, top);
    }

    function cutout(left, bottom, right, top) {
        if (left === lastLeft && bottom === lastBottom && right === lastRight && top === lastTop) return;
        lastLeft = left;
        lastBottom = bottom;
        lastRight = right;
        lastTop = top;
        band(0, -1, -1, 1, bottom);
        band(6, -1, top, 1, 1);
        band(12, -1, bottom, left, top);
        band(18, right, bottom, 1, top);
        position.needsUpdate = true;
    }

    function update(whole) {
        // During a Zen transition the sheet is translucent. A zero-size
        // cutout in the top right corner draws the whole beach.
        const paper = !whole && document.querySelector('.paper');
        if (!paper || getComputedStyle(paper.parentElement).opacity !== '1') {
            cutout(1, 1, 1, 1);
            return;
        }
        const box = paper.getBoundingClientRect();
        const left = clip(2 * (box.left + INSET_X) / innerWidth - 1);
        const right = clip(2 * (box.right - INSET_X) / innerWidth - 1);
        const top = clip(1 - 2 * (box.top + INSET_Y) / innerHeight);
        const bottom = clip(1 - 2 * (box.bottom - INSET_Y) / innerHeight);
        cutout(left, Math.min(top, bottom), Math.max(left, right), top);
    }

    update(true);
    return { geometry, update };
}

// Render to a texture or to the canvas (null). Expose the scene for
// precompilation and the uniforms for changes between draws.
export function screenPass(renderer, material, geometry = fullScreenTriangle()) {
    const scene = new THREE.Scene();
    const mesh = new THREE.Mesh(geometry, material);
    mesh.frustumCulled = false;
    scene.add(mesh);
    const camera = new THREE.Camera();
    return {
        uniforms: material.uniforms,
        scene,
        render(target) {
            renderer.setRenderTarget(target);
            renderer.render(scene, camera);
        }
    };
}

// Allocate GPU storage on first use. setSize keeps the texture references
// held by the passes valid when the drawing buffer changes size.
export function hdrTarget({ depthTexture = null, count = 1 } = {}) {
    return new THREE.WebGLRenderTarget(1, 1, {
        count,
        type: THREE.HalfFloatType,
        minFilter: THREE.LinearFilter,
        magFilter: THREE.LinearFilter,
        wrapS: THREE.ClampToEdgeWrapping,
        wrapT: THREE.ClampToEdgeWrapping,
        depthBuffer: depthTexture !== null,
        depthTexture
    });
}

// Read last frame, write this frame, then swap. A pass must never sample
// a texture attached to the framebuffer it is currently drawing into.
export function doubleBuffer(options) {
    return {
        read: hdrTarget(options),
        write: hdrTarget(options),
        setSize(width, height) {
            this.read.setSize(width, height);
            this.write.setSize(width, height);
        },
        swap() {
            const previous = this.read;
            this.read = this.write;
            this.write = previous;
        }
    };
}
