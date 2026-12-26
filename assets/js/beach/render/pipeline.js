// One call draws one frame. Scheduling and recovery live in main.js.
// The scene writes linear light and depth. The post passes read those
// targets and composite the optional rain layer after temporal smoothing.
import * as THREE from 'three';
import { clock } from '../math.js';
import { session } from '../../storage.js';
import { createBeachCamera } from './camera.js';
import { createPost } from './post.js';
import { initialQuality, lowerQuality, renderSize } from './quality.js';
import { createScene } from './scene.js';
import { createScreenMask } from './screen.js';
import { createStill } from './still.js';

// The driver reports line numbers in the assembled shader. Include the
// offending line so it can be found in the original GLSL modules.
function shaderError(gl, program, vertex, fragment) {
    const messages = [gl.getProgramInfoLog(program)?.trim()];
    for (const shader of [vertex, fragment]) {
        const log = gl.getShaderInfoLog(shader)?.trim();
        if (!log) continue;
        messages.push(log);
        const line = /ERROR:\s*\d+:(\d+)/.exec(log);
        if (line) messages.push(gl.getShaderSource(shader)?.split('\n')[Number(line[1]) - 1]?.trim());
    }
    throw new Error(messages.filter(Boolean).join('\n') || 'Could not link a beach shader.');
}

function createRenderer(canvas, context) {
    const renderer = new THREE.WebGLRenderer({ canvas, context });
    THREE.ColorManagement.enabled = false;
    renderer.outputColorSpace = THREE.LinearSRGBColorSpace;
    renderer.autoClear = false;
    renderer.debug.onShaderError = shaderError;
    return renderer;
}

export function createPipeline(canvas, context, paused) {
    const renderer = createRenderer(canvas, context);
    const uRes = { value: new THREE.Vector2() };
    const uTime = { value: clock() };
    const uSunDir = { value: new THREE.Vector3() };
    const view = createBeachCamera({ uRes, uSunDir }, paused);
    const mask = createScreenMask();
    const post = createPost(renderer, { uRes, uTime }, mask.geometry, view.camera);
    const scene = createScene(renderer, { uRes, uTime, uSunDir, ...view.matrices }, mask.geometry);
    const still = createStill(canvas);
    let current;
    let quality;
    let sizeDirty = true;
    let unmaskedFrames = 0;

    function setScene(sample) {
        if (sample === current) return false;
        current = sample;
        scene.setLighting(sample);
        return true;
    }

    function selectQuality(next) {
        if (!next) return;
        // Changing only the screen resolution preserves the foam simulation.
        if (next.name !== quality?.name) {
            scene.setQuality(next);
            session.set('beach-quality', next.name);
        }
        quality = next;
        sizeDirty = true;
    }

    // Resizing clears the canvas. Defer it until just before drawing.
    function resize() {
        sizeDirty = false;
        const { width, height } = renderSize(innerWidth, innerHeight, devicePixelRatio || 1, quality.resolution);
        if (uRes.value.x === width && uRes.value.y === height) return;
        renderer.setSize(width, height, false);
        view.camera.aspect = width / height;
        uRes.value.set(width, height);
        scene.resize(width, height);
        post.resize(scene.target);
    }

    // A null frame draws a complete still with no jitter or simulation step.
    function render(frame = null, transitioning = false) {
        if (frame?.stepDown) selectQuality(lowerQuality(quality));
        const animated = frame !== null;
        // Fill both temporal buffers before skipping pixels behind the paper.
        // Fades and snapshots also need an unobstructed picture.
        if (sizeDirty || !animated) unmaskedFrames = 2;
        const capture = still.due(transitioning ? null : current.pageLight);
        mask.update(unmaskedFrames > 0 || transitioning || capture);
        if (animated && unmaskedFrames > 0) unmaskedFrames--;
        if (sizeDirty) resize();

        if (!paused()) uTime.value = clock();
        view.update(animated);
        const rain = scene.render(view.camera, frame?.dt ?? 0);
        post.render(frame, rain, quality.focus);
        if (capture) still.take(current.pageLight);
    }

    function compile() {
        const scenes = [...scene.scenes, ...post.scenes];
        return Promise.all(scenes.map(pass => renderer.compileAsync(pass, view.camera)));
    }

    selectQuality(initialQuality({
        saved: session.get('beach-quality'),
        touch: matchMedia('(pointer: coarse)').matches,
        cores: navigator.hardwareConcurrency,
        memory: navigator.deviceMemory
    }));
    return { compile, setScene, render, invalidateSize() { sizeDirty = true; } };
}
