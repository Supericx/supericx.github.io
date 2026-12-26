import assert from 'node:assert/strict';
import test from 'node:test';
import { SURF_PERIOD, arrival, breakPower, surfLevels, waveSize } from '../../assets/js/beach/waves.js';

const hour = 3600;

test('crests stay in order and join seamlessly when the scene clock wraps', () => {
    const cycle = hour / SURF_PERIOD;
    assert.ok(Number.isInteger(cycle));
    for (let n = -2; n < cycle + 2; n++) {
        assert.ok(arrival(n + 1) > arrival(n));
        assert.ok(Math.abs(arrival(n + cycle) - arrival(n) - hour) < 1e-9);
        assert.ok(Math.abs(waveSize(n + cycle) - waveSize(n)) < 1e-9);
        const power = breakPower(waveSize(n));
        assert.ok(power >= 0 && power <= 1);
    }
});

test('audio levels repeat with the waves and stay finite between crests', () => {
    for (let second = 0; second < hour; second += 0.5) {
        const levels = surfLevels(second);
        const next = surfLevels(second + hour);
        for (const name of ['crash', 'swash', 'fizz']) {
            assert.ok(Number.isFinite(levels[name]) && levels[name] >= 0);
            assert.ok(Math.abs(levels[name] - next[name]) < 1e-8, name + ' at ' + second);
        }
    }
});
