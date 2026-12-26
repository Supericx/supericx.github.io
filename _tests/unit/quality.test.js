import assert from 'node:assert/strict';
import test from 'node:test';
import { createFrameClock, initialQuality, lowerQuality, renderSize } from '../../assets/js/beach/render/quality.js';

test('device hints set a starting level while a valid saved level wins', () => {
    const desktop = { touch: false, cores: 8, memory: 8 };
    assert.equal(initialQuality(desktop).name, 'high');
    assert.equal(initialQuality({ ...desktop, touch: true }).name, 'medium');
    assert.equal(initialQuality({ ...desktop, touch: true, memory: 2 }).name, 'low');
    assert.equal(initialQuality({ ...desktop, saved: 'low' }).name, 'low');
    assert.equal(initialQuality({ ...desktop, saved: 'obsolete' }).name, 'high');
});

test('sustained slowness lowers detail first and stops at the resolution floor', () => {
    let level = initialQuality({ saved: 'high' });
    for (const name of ['medium', 'low']) {
        const next = lowerQuality(level);
        assert.equal(next.name, name);
        assert.ok(next.resolution < level.resolution);
        assert.ok(next.foam[0] < level.foam[0]);
        assert.ok(next.rain < level.rain && next.spray < level.spray);
        level = next;
    }
    assert.equal(level.focus, false);
    for (const resolution of [0.4, 0.35]) {
        level = lowerQuality(level);
        assert.equal(level.resolution, resolution);
        assert.equal(level.name, 'low');
    }
    assert.equal(lowerQuality(level), null);
    assert.equal(initialQuality({ saved: 'low' }).resolution, 0.5);
});

test('the drawing buffer respects width and area limits after rounding', () => {
    for (const [w, h] of [[0, 0], [390, 844], [1024, 2732], [1499, 2498], [3840, 2160], [5120, 1440]]) {
        const { width, height } = renderSize(w, h, 3, 0.75);
        assert.ok(width > 0 && height > 0);
        assert.ok(width <= 1600 && width * height <= 1600 * 1200);
        if (w && h) assert.ok(Math.abs((width / height) / (w / h) - 1) < 0.005);
    }
});

test('resolution-only steps shrink the actual buffer even under a pixel or width cap', () => {
    const low = initialQuality({ saved: 'low' });
    const smaller = lowerQuality(low);
    const smallest = lowerQuality(smaller);
    for (const screen of [[2560, 1440, 2], [390, 844, 3], [1024, 2732, 3], [1366, 768, 1]]) {
        const base = renderSize(...screen, low.resolution);
        for (const level of [smaller, smallest]) {
            const actual = renderSize(...screen, level.resolution);
            const ratio = level.resolution / low.resolution;
            assert.ok(Math.abs(actual.width - base.width * ratio) <= 1);
            assert.ok(Math.abs(actual.height - base.height * ratio) <= 1);
        }
    }
    assert.deepEqual(renderSize(2560, 1440, 2, low.resolution), { width: 1600, height: 900 });
});

test('the clock accepts two 60 Hz frames as one animation step', () => {
    const tick = createFrameClock();
    assert.deepEqual(tick(0), { dt: 0, reset: true, stepDown: false });
    assert.equal(tick(16.7), null);
    assert.equal(tick(33.3).reset, false);
    assert.equal(tick(50), null);
    assert.ok(Math.abs(tick(66.6).dt - 0.0333) < 1e-10);
});

test('rounded timestamps keep a steady cadence without a burst after a stall', () => {
    const tick = createFrameClock();
    const times = [0, 16, 32, 50, 67, 83, 99, 117, 133, 150, 166];
    assert.deepEqual(times.filter(tick), [0, 32, 67, 99, 133, 166]);
    assert.equal(tick(2000).reset, true);
    assert.equal(tick(2017), null);
    assert.equal(tick(2032).dt, 0.032);
});

test('steady animation averages 30 fps across common display refresh rates', () => {
    for (const hz of [60, 75, 90, 100, 120, 144, 165, 240]) {
        const tick = createFrameClock();
        let draws = 0;
        // The first frame is immediate. Measure the next ten full seconds
        // after the clock has settled into the display's refresh cycle.
        for (let frame = 0; frame < hz * 11; frame++) {
            const draw = tick(frame * 1000 / hz);
            if (draw && frame >= hz) draws++;
        }
        assert.equal(draws, 300, hz + ' Hz');
    }
});

test('alternating three and five refreshes per draw on a 60 Hz display still triggers a reduction', () => {
    const tick = createFrameClock();
    let now = 0;
    tick(now);
    for (let i = 1; i <= 42; i++) {
        now += (i % 2 ? 3 : 5) * 1000 / 60;
        assert.equal(tick(now).stepDown, i % 21 === 0);
    }
});

test('one compilation stall and a temporary slowdown do not carry into the next sample', () => {
    const tick = createFrameClock();
    let now = 0;
    tick(now);
    const draw = duration => tick(now += duration).stepDown;
    assert.equal(draw(900), false);
    for (let i = 0; i < 20; i++) assert.equal(draw(50), false);
    for (let i = 0; i < 10; i++) assert.equal(draw(60), false);
    for (let i = 0; i < 11; i++) assert.equal(draw(34), false);
    for (let i = 0; i < 20; i++) assert.equal(draw(60), false);
    assert.equal(draw(60), true);
});

test('a long gap invalidates history and breaks a sequence of slow frames', () => {
    const tick = createFrameClock();
    let now = 0;
    tick(now);
    const slowFrame = () => tick(now += 60);
    for (let i = 0; i < 20; i++) assert.equal(slowFrame().stepDown, false);
    now += 3000;
    assert.deepEqual(tick(now), { dt: 0.1, reset: true, stepDown: false });
    for (let i = 0; i < 20; i++) assert.equal(slowFrame().stepDown, false);
    assert.equal(slowFrame().stepDown, true);
    assert.equal(slowFrame().stepDown, false);
});
