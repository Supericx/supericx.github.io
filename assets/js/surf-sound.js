/*
 * The sound of the surf, made in the browser from filtered noise and timed
 * to the waves that the beach (assets/js/beach/) draws.
 *
 * Straight ahead (x = 0) the beach runs its surf on a 9-second clock: a bore
 * of whitewater reaches the shore whenever (wall-clock seconds % 3600) / 9
 * passes a whole number. So, from the clock alone, each wave can be heard
 * breaking out at sea, roaring in, rushing up the sand and fizzing back.
 * When it rains (window.Beach.rain()), a patter of rain joins in.
 *
 * Off until the visitor turns it on (window.SurfSound.toggle()); the choice
 * is remembered. A browser only lets a page start sound after a click or
 * key press on it, so on later pages it resumes at the first one.
 */
(function () {
    'use strict';

    var AudioContextClass = window.AudioContext || window.webkitAudioContext;
    if (!AudioContextClass) return;

    // Must match SURF_PERIOD and SURF_LENGTH in assets/js/beach/glsl.js.
    var PERIOD = 9;
    var LENGTH = 27;
    var VOLUME = 0.5;

    function clock() {
        return (Date.now() / 1000) % 3600;
    }
    function fract(x) {
        return x - Math.floor(x);
    }
    // hash() and waveSize() from the shader, so a big wave sounds big.
    function hash(x, y) {
        var qx = fract(x * 0.1031);
        var qy = fract(y * 0.1031);
        var qz = qx;
        var d = qx * (qy + 33.33) + qy * (qz + 33.33) + qz * (qx + 33.33);
        qx += d;
        qy += d;
        qz += d;
        return fract((qx + qy) * qz);
    }
    function waveSize(n) {
        return 0.6 + 0.8 * hash(n, 1.7);
    }

    // How loud each part of the sound is right now, 0..~1.4.
    function surf() {
        var psi = clock() / PERIOD;
        var f = fract(psi);
        var n = Math.floor(psi);
        // The next wave breaks roughly where breakDistance() puts it.
        var next = waveSize(n + 1);
        var sinceBreak = (f - (1 - (6 + 10 * next) / LENGTH)) * PERIOD;
        var crash = sinceBreak > 0
            ? next * (1 - Math.exp(-sinceBreak / 0.25)) * (0.35 + 0.65 * Math.exp(-sinceBreak / 1.8))
            : 0;
        // The last wave rushes up the sand, then slides back with a fizz.
        var size = waveSize(n);
        var sinceShore = f * PERIOD;
        // The last wave's roar dies away as it turns into the swash.
        crash = Math.max(crash, size * 0.35 * Math.exp(-sinceShore / 0.8));
        var swash = size * (1 - Math.exp(-sinceShore / 0.15)) * Math.exp(-sinceShore / 1.2);
        var fizz = size * Math.min(1, Math.max(0, (sinceShore - 0.8) / 0.8)) * Math.exp(-sinceShore / 2.5);
        return { crash: crash, swash: swash, fizz: fizz };
    }

    var context = null;
    var master;
    var layers;
    var ticker = null;
    var on = false;

    function noise(seconds) {
        var buffer = context.createBuffer(2, Math.round(context.sampleRate * seconds), context.sampleRate);
        for (var channel = 0; channel < 2; channel++) {
            var data = buffer.getChannelData(channel);
            for (var i = 0; i < data.length; i++) data[i] = Math.random() * 2 - 1;
        }
        return buffer;
    }

    // Looping noise through a filter and a gain. Each layer starts at a
    // different point in the buffer so the layers don't move together.
    function layer(buffer, type, frequency, q, offset) {
        var source = context.createBufferSource();
        source.buffer = buffer;
        source.loop = true;
        var filter = context.createBiquadFilter();
        filter.type = type;
        filter.frequency.value = frequency;
        filter.Q.value = q;
        var gain = context.createGain();
        gain.gain.value = 0;
        source.connect(filter).connect(gain).connect(master);
        source.start(0, offset);
        return { filter: filter, gain: gain };
    }

    function build() {
        context = new AudioContextClass();
        var limiter = context.createDynamicsCompressor();
        limiter.threshold.value = -12;
        limiter.ratio.value = 4;
        limiter.connect(context.destination);
        master = context.createGain();
        master.gain.value = 0;
        master.connect(limiter);
        var buffer = noise(6);
        layers = {
            rumble: layer(buffer, 'lowpass', 160, 0.5, 0),
            crash: layer(buffer, 'lowpass', 500, 0.7, 1.5),
            swash: layer(buffer, 'bandpass', 1100, 0.6, 3),
            fizz: layer(buffer, 'highpass', 4000, 0.5, 4.5),
            rain: layer(buffer, 'bandpass', 5000, 0.35, 2.2)
        };
        layers.rumble.gain.gain.value = 0.5;
    }

    function tick() {
        var level = surf();
        var now = context.currentTime;
        layers.crash.filter.frequency.setTargetAtTime(350 + 1700 * level.crash, now, 0.08);
        layers.crash.gain.gain.setTargetAtTime(0.06 + 0.8 * level.crash, now, 0.08);
        layers.swash.gain.gain.setTargetAtTime(0.45 * level.swash, now, 0.08);
        layers.fizz.gain.gain.setTargetAtTime(0.22 * level.fizz, now, 0.1);
        // Rain: a steady patter that comes and goes with the weather.
        var rain = window.Beach && window.Beach.rain ? window.Beach.rain() : 0;
        layers.rain.gain.gain.setTargetAtTime(rain * (0.16 + 0.03 * Math.sin(now * 0.7)), now, 0.4);
    }

    function remember(value) {
        try {
            localStorage.setItem('beach-sound', value ? 'on' : 'off');
        } catch (error) { /* storage unavailable */ }
    }

    function announce() {
        document.dispatchEvent(new CustomEvent('surf:sound', { detail: on }));
    }

    // Resume at the next click or key press if the browser kept us quiet.
    function resumeOnGesture() {
        function resume() {
            window.removeEventListener('pointerdown', resume, true);
            window.removeEventListener('keydown', resume, true);
            if (on && context && document.visibilityState === 'visible') context.resume();
        }
        window.addEventListener('pointerdown', resume, true);
        window.addEventListener('keydown', resume, true);
    }

    function start() {
        if (!context) build();
        on = true;
        context.resume();
        if (context.state !== 'running') resumeOnGesture();
        master.gain.cancelScheduledValues(context.currentTime);
        master.gain.setTargetAtTime(VOLUME, context.currentTime, 0.6);
        if (!ticker) ticker = setInterval(tick, 50);
        tick();
        remember(true);
        announce();
    }

    function stop() {
        on = false;
        remember(false);
        announce();
        if (!context) return;
        master.gain.cancelScheduledValues(context.currentTime);
        master.gain.setTargetAtTime(0, context.currentTime, 0.2);
        clearInterval(ticker);
        ticker = null;
        setTimeout(function () {
            if (!on) context.suspend();
        }, 1200);
    }

    // No sound from a tab nobody is looking at.
    document.addEventListener('visibilitychange', function () {
        if (!context || !on) return;
        if (document.visibilityState === 'hidden') context.suspend();
        else context.resume();
    });

    window.SurfSound = {
        isOn: function () { return on; },
        toggle: function () {
            if (on) stop();
            else start();
        }
    };

    try {
        if (localStorage.getItem('beach-sound') === 'on') start();
    } catch (error) { /* storage unavailable */ }
})();
