// Linear HDR in, graded sRGB out. The sea and drops share depth, but rain
// stays out of the temporal history so fast, thin streaks remain visible.
import * as THREE from 'three';
import { doubleBuffer, hdrTarget, screenPass, VERTEX } from './screen.js';
import { SMOOTH, FOCUS, BRIGHT, DOWN, UP, FINISH } from './glsl/post.js';

const BLOOM_LEVELS = 5;
const STREAK_LEVEL = 2;
const sampler = () => ({ value: null });

function createBuffers() {
    const bloom = Array.from({ length: BLOOM_LEVELS }, (_, i) => {
        const light = hdrTarget();
        // The smallest image starts the return trip without another draw.
        const combined = i === BLOOM_LEVELS - 1 ? light : hdrTarget();
        return { light, combined, texel: new THREE.Vector2() };
    });
    return { history: doubleBuffer(), focused: hdrTarget(), bloom };
}

export function createPost(renderer, { uTime, uRes }, mask, camera) {
    function pass(fragmentShader, uniforms, geometry) {
        return screenPass(renderer, new THREE.ShaderMaterial({
            vertexShader: VERTEX, fragmentShader, uniforms,
            depthTest: false, depthWrite: false, toneMapped: false
        }), geometry);
    }

    const source = sampler();
    const texel = { value: new THREE.Vector2() };
    const depth = { uDepth: sampler(), uNear: { value: camera.near }, uFar: { value: camera.far } };
    const smooth = pass(SMOOTH, {
        uCurrent: source, uHistory: sampler(), uHistoryWeight: { value: 0 }, uTexel: texel, ...depth
    }, mask);
    const focus = pass(FOCUS, {
        uImage: sampler(), uOverlay: sampler(), uRaining: { value: false },
        uRadius: { value: 0 }, uTexel: texel, ...depth
    }, mask);
    const bright = pass(BRIGHT, { uImage: sampler(), uTexel: texel, uThreshold: { value: 1.8 } });
    const down = pass(DOWN, { uImage: sampler(), uTexel: { value: null } });
    const up = pass(UP, {
        uSmaller: sampler(), uLevel: sampler(), uTexel: { value: null }, uLevelTexel: { value: null }
    });
    const finish = pass(FINISH, {
        uImage: sampler(), uBloom: sampler(), uStreak: sampler(), uRes, uTime,
        uBloomStrength: { value: 0.06 }, uStreakStrength: { value: 0.01 },
        uSharpen: { value: 0.35 }, toneMappingExposure: { value: 0.5 }
    });

    let buffers;
    let historyValid = false;

    // Configure all size-dependent inputs together, only on a real resize.
    function resize(scene) {
        buffers ??= createBuffers();
        const { width, height } = scene;
        source.value = scene.texture;
        depth.uDepth.value = scene.depthTexture;
        texel.value.set(1 / width, 1 / height);
        buffers.history.setSize(width, height);
        buffers.focused.setSize(width, height);
        historyValid = false;

        let w = width;
        let h = height;
        for (const { light, combined, texel: step } of buffers.bloom) {
            w = Math.max(1, Math.floor(w / 2));
            h = Math.max(1, Math.floor(h / 2));
            light.setSize(w, h);
            if (combined !== light) combined.setSize(w, h);
            step.set(1 / w, 1 / h);
        }
        finish.uniforms.uBloom.value = buffers.bloom[0].combined.texture;
        finish.uniforms.uStreak.value = buffers.bloom[STREAK_LEVEL].combined.texture;
    }

    function resolveFrame(frame) {
        if (!frame) {
            historyValid = false;
            return source.value;
        }
        const { history } = buffers;
        smooth.uniforms.uHistory.value = history.read.texture;
        smooth.uniforms.uHistoryWeight.value = historyValid && !frame.reset ? 1 : 0;
        smooth.render(history.write);
        history.swap();
        historyValid = true;
        return history.read.texture;
    }

    function applyLens(image, rain, focusEnabled) {
        if (!focusEnabled && !rain) return image;
        const { uniforms } = focus;
        uniforms.uImage.value = image;
        uniforms.uOverlay.value = rain?.texture ?? null;
        uniforms.uRaining.value = Boolean(rain);
        uniforms.uRadius.value = focusEnabled ? buffers.focused.height * 0.005 : 0;
        focus.render(buffers.focused);
        return buffers.focused.texture;
    }

    // Isolate bright light, halve five times in total, then add each
    // smaller image back into its neighbour without reading the output.
    function bloom(image) {
        const levels = buffers.bloom;
        bright.uniforms.uImage.value = image;
        bright.render(levels[0].light);
        for (let i = 1; i < levels.length; i++) {
            const previous = levels[i - 1];
            down.uniforms.uImage.value = previous.light.texture;
            down.uniforms.uTexel.value = previous.texel;
            down.render(levels[i].light);
        }
        for (let i = levels.length - 2; i >= 0; i--) {
            const level = levels[i];
            const smaller = levels[i + 1];
            up.uniforms.uSmaller.value = smaller.combined.texture;
            up.uniforms.uLevel.value = level.light.texture;
            up.uniforms.uTexel.value = smaller.texel;
            up.uniforms.uLevelTexel.value = level.texel;
            up.render(level.combined);
        }
    }

    function render(frame, rain, focusEnabled) {
        const resolved = resolveFrame(frame);
        const image = applyLens(resolved, rain, focusEnabled);
        bloom(image);
        finish.uniforms.uImage.value = image;
        finish.render(null);
    }

    return { scenes: [smooth, focus, bright, down, up, finish].map(stage => stage.scene), resize, render };
}
