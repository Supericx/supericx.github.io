import assert from 'node:assert/strict';
import test from 'node:test';
import * as THREE from 'three';
import { sceneFor, weatherFor, weathered } from '../../assets/js/beach/light.js';
import { createPost } from '../../assets/js/beach/render/post.js';
import { initialQuality } from '../../assets/js/beach/render/quality.js';
import { createScene } from '../../assets/js/beach/render/scene.js';
import { createScreenMask } from '../../assets/js/beach/render/screen.js';

// Exercise the real materials, textures and pass order on machines without
// WebGL. Record inputs at draw time because the same uniforms are reused.
function setup() {
    let target;
    const draws = [];
    const renderer = {
        setRenderTarget(next) { target = next; },
        state: { buffers: { depth: { setClear() {} } } },
        clear() {},
        setClearColor() {},
        render(scene) {
            const { uniforms } = scene.children[0].material;
            const inputs = {};
            for (const [key, { value }] of Object.entries(uniforms)) {
                assert.ok(!target?.textures.includes(value), key + ' samples the current output');
                inputs[key] = value;
            }
            draws.push({ target, inputs, scene });
        }
    };
    const camera = new THREE.PerspectiveCamera();
    const frame = {
        uRes: { value: new THREE.Vector2() },
        uTime: { value: 10 },
        uSunDir: { value: new THREE.Vector3() }
    };
    const mask = createScreenMask().geometry;
    const scene = createScene(renderer, frame, mask);
    const post = createPost(renderer, frame, mask, camera);

    function resize(width, height) {
        frame.uRes.value.set(width, height);
        scene.resize(width, height);
        post.resize(scene.target);
    }

    function choose(quality, weather) {
        const sceneNow = sceneFor('day');
        const weatherNow = weatherFor(weather);
        scene.setLighting({ sceneNow, weatherNow, light: weathered(sceneNow, weatherNow) });
        const level = initialQuality({ saved: quality });
        scene.setQuality(level);
        return level;
    }

    resize(641, 387);
    choose('high', 'clear');
    return { camera, scene, post, draws, frame, resize, choose };
}

test('foam reads the last two maps and starts fresh after a pause or clock jump', () => {
    const { scene, camera, frame, draws } = setup();
    function step(time, dt) {
        draws.length = 0;
        frame.uTime.value = time;
        scene.render(camera, dt);
        const [grid, world] = draws;
        assert.equal(world.inputs.uFoamMap, grid.target.textures[0]);
        assert.equal(world.inputs.uFlowMap, grid.target.textures[1]);
        return grid;
    }
    const first = step(10, 0);
    assert.equal(first.inputs.uHistory, 0);
    const next = step(10.04, 0.04);
    assert.equal(next.inputs.uPrev, first.target.textures[0]);
    assert.equal(next.inputs.uPrevFlow, first.target.textures[1]);
    assert.equal(next.inputs.uHistory, 1);
    assert.equal(step(10.04, 0).inputs.uHistory, 0);
    assert.equal(step(0.01, 0.04).inputs.uHistory, 0);
});

test('quality changes trim the same particle buffers and preserve paired rain vertices', () => {
    const { camera, scene, choose, draws } = setup();
    function particlesAt(name) {
        const level = choose(name, 'rain');
        draws.length = 0;
        scene.render(camera, 0.04);
        const [grid, surface, overlay] = draws;
        const spray = surface.scene.children.find(object => object.isPoints).geometry;
        const rain = overlay.scene.children.find(object => object.isLineSegments).geometry;
        assert.deepEqual([grid.target.width, grid.target.height], level.foam);
        assert.equal(spray.drawRange.count, level.spray);
        assert.equal(rain.drawRange.count, 2 * level.rain);
        assert.ok(spray.drawRange.count <= spray.attributes.seed.count);
        assert.ok(rain.drawRange.count <= rain.attributes.seed.count);
        return { spray: spray.attributes.seed, rain: rain.attributes.seed, tail: rain.attributes.tail };
    }

    const full = particlesAt('high');
    for (const level of ['medium', 'low']) {
        const reduced = particlesAt(level);
        assert.equal(reduced.spray, full.spray);
        assert.equal(reduced.rain, full.rain);
        assert.equal(reduced.tail, full.tail);
    }

    const { rain, tail } = full;
    assert.equal(tail.count, rain.count);
    for (let i = 0; i < rain.count; i += 2) {
        assert.equal(tail.getX(i), 0);
        assert.equal(tail.getX(i + 1), 1);
        for (let channel = 0; channel < 4; channel++) {
            assert.equal(rain.getComponent(i, channel), rain.getComponent(i + 1, channel));
        }
    }
});

test('rain uses the sea depth and is added after temporal smoothing even with focus off', () => {
    const { scene, post, camera, draws, choose, resize } = setup();
    choose('low', 'clear');
    assert.equal(scene.render(camera, 0), null);
    assert.equal(draws.length, 2);

    choose('low', 'rain');
    const rain = scene.render(camera, 0);
    assert.ok(rain.depthTexture.isDepthTexture);
    assert.equal(rain.depthTexture, scene.target.depthTexture);
    resize(320, 481);
    assert.equal(scene.render(camera, 0), rain);
    assert.equal(rain.depthTexture, scene.target.depthTexture);
    assert.deepEqual([rain.width, rain.height], [320, 481]);
    draws.length = 0;
    post.render({ reset: true }, rain, false);
    const [smooth, lens] = draws;
    assert.equal(smooth.inputs.uCurrent, scene.target.texture);
    assert.equal(lens.inputs.uImage, smooth.target.texture);
    assert.equal(lens.inputs.uOverlay, rain.texture);
    assert.equal(lens.inputs.uRadius, 0);
    assert.equal(draws.at(-1).inputs.uImage, lens.target.texture);
});

test('temporal smoothing rejects stale history after gaps, still frames and resizes', () => {
    const { draws, post, resize, scene } = setup();
    function render(frame) {
        draws.length = 0;
        post.render(frame, null, false);
        return draws[0];
    }
    const first = render({});
    assert.equal(first.inputs.uHistoryWeight, 0);
    const next = render({});
    assert.equal(next.inputs.uHistory, first.target.texture);
    assert.equal(next.inputs.uHistoryWeight, 1);
    assert.equal(render({ reset: true }).inputs.uHistoryWeight, 0);
    assert.equal(render(null).inputs.uImage, scene.target.texture);
    assert.equal(render({}).inputs.uHistoryWeight, 0);

    resize(320, 481);
    const resized = render({});
    assert.equal(resized.inputs.uHistoryWeight, 0);
    assert.ok(resized.target === first.target || resized.target === next.target);
    assert.equal(resized.target.width, 320);
    assert.equal(resized.target.height, 481);
});

test('bloom halves odd sizes, reuses the smaller levels and finishes on the canvas', () => {
    const { draws, post, resize } = setup();
    post.render(null, null, false);
    const sizes = draws.map(({ target: output }) => output && [output.width, output.height]);
    assert.deepEqual(sizes, [
        [320, 193], [160, 96], [80, 48], [40, 24], [20, 12],
        [40, 24], [80, 48], [160, 96], [320, 193], null
    ]);
    assert.equal(draws.at(-1).inputs.uBloom, draws.at(-2).target.texture);
    assert.equal(draws.at(-1).inputs.uStreak, draws.at(-4).target.texture);
    const targets = draws.map(draw => draw.target);
    resize(1, 1);
    draws.length = 0;
    post.render(null, null, false);
    draws.forEach(({ target: output }, i) => {
        assert.equal(output, targets[i]);
        if (output) assert.equal(output.width * output.height, 1);
    });
});
