/*
 * The sound of the surf, made in the browser from filtered noise and timed
 * to the waves that the beach (assets/js/beach/) draws.
 *
 * Each wave has its own arrival time and amplitude. The same sequence
 * drives the visible breaker, the rush up the sand and the fizz on return.
 * When it rains (window.Beach.rain()), a patter of rain joins in.
 *
 * Off until the visitor turns it on (window.SurfSound.toggle()); the choice
 * is remembered. A browser only lets a page start sound after a click or
 * key press on it, so on later pages it resumes at the first one.
 */
const AudioContextClass = window.AudioContext || window.webkitAudioContext;
if (AudioContextClass) setUp();

function setUp() {
    // Centreline schedule shared with arrival(), waveSize() and swashAt() in
    // assets/js/beach/glsl/surf.js, and hash() in glsl/common.js. Times and
    // distances are seconds and metres.
    const PERIOD = 9;
    const SPEED = 3;
    const SET_ANGLE = 2 * Math.PI / 400;
    const VOLUME = 0.5;

    function clock() {
        return (Date.now() / 1000) % 3600;
    }

    function arrival(n) {
        return PERIOD * n + 1.22 * Math.sin(93 * SET_ANGLE * n) + 0.53 * Math.sin(171 * SET_ANGLE * n);
    }

    function waveSize(n) {
        const a = SET_ANGLE * n;
        const group = 0.68 * Math.sin(47 * a + 2.1) + 0.32 * Math.sin(23 * a - 1.3);
        const size = 1 + 0.25 * Math.sin(61 * a + 0.65) + 0.16 * Math.sin(149 * a + 0.4);
        return size * (0.56 + 0.44 * smoothstep(-0.97, -0.09, group));
    }

    function smoothstep(lo, hi, value) {
        const x = Math.max(0, Math.min(1, (value - lo) / (hi - lo)));
        return x * x * (3 - 2 * x);
    }

    function breakPower(size) {
        return smoothstep(0.46, 0.91, size);
    }

    function surf() {
        const t = clock();
        const atSand = t - 0.8 / SPEED;
        let n = Math.round(atSand / PERIOD);
        if (atSand < arrival(n)) n--;
        // A short set can have a second crest breaking offshore before
        // the first one reaches the sand. Include both in the roar.
        let crash = 0;
        for (let i = 1; i <= 2; i++) {
            const next = waveSize(n + i);
            const sinceBreak = t - arrival(n + i) + (6 + 10 * next) / SPEED;
            if (sinceBreak > 0) {
                const onset = 1 - Math.exp(-sinceBreak / 0.25);
                crash = Math.max(crash, next * breakPower(next) * onset * (0.35 + 0.65 * Math.exp(-sinceBreak / 1.8)));
            }
        }
        // The last wave rushes up the sand, then slides back with a fizz.
        let size = waveSize(n);
        const sinceShore = atSand - arrival(n);
        // The last wave's roar dies away as it turns into the swash.
        crash = Math.max(crash, size * breakPower(size) * 0.35 * Math.exp(-sinceShore / 0.8));
        size *= 0.2 + 0.8 * breakPower(size);
        const swash = size * (1 - Math.exp(-sinceShore / 0.15)) * Math.exp(-sinceShore / 1.2);
        const fizz = size * Math.min(1, Math.max(0, (sinceShore - 0.8) / 0.8)) * Math.exp(-sinceShore / 2.5);
        return { crash, swash, fizz };
    }

    let context = null;
    let master;
    let layers;
    let ticker = null;
    let on = false;

    function noise(seconds) {
        const buffer = context.createBuffer(2, Math.round(context.sampleRate * seconds), context.sampleRate);
        for (let channel = 0; channel < 2; channel++) {
            const data = buffer.getChannelData(channel);
            for (let i = 0; i < data.length; i++) data[i] = Math.random() * 2 - 1;
        }
        return buffer;
    }

    // Looping noise through a filter and a gain. Each layer starts at a
    // different point in the buffer so the layers don't move together.
    function layer(buffer, type, frequency, q, offset) {
        const source = context.createBufferSource();
        source.buffer = buffer;
        source.loop = true;
        const filter = context.createBiquadFilter();
        filter.type = type;
        filter.frequency.value = frequency;
        filter.Q.value = q;
        const gain = context.createGain();
        gain.gain.value = 0;
        source.connect(filter).connect(gain).connect(master);
        source.start(0, offset);
        return { filter, gain };
    }

    function build() {
        context = new AudioContextClass();
        const limiter = context.createDynamicsCompressor();
        limiter.threshold.value = -12;
        limiter.ratio.value = 4;
        limiter.connect(context.destination);
        master = context.createGain();
        master.gain.value = 0;
        master.connect(limiter);
        const buffer = noise(6);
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
        const level = surf();
        const now = context.currentTime;
        layers.crash.filter.frequency.setTargetAtTime(350 + 1700 * level.crash, now, 0.08);
        layers.crash.gain.gain.setTargetAtTime(0.06 + 0.8 * level.crash, now, 0.08);
        layers.swash.gain.gain.setTargetAtTime(0.45 * level.swash, now, 0.08);
        layers.fizz.gain.gain.setTargetAtTime(0.22 * level.fizz, now, 0.1);
        // Rain: a steady patter that comes and goes with the weather.
        const rain = window.Beach && window.Beach.rain ? window.Beach.rain() : 0;
        layers.rain.gain.gain.setTargetAtTime(rain * (0.16 + 0.03 * Math.sin(now * 0.7)), now, 0.4);
    }

    function remember(value) {
        try {
            localStorage.setItem('beach-sound', value ? 'on' : 'off');
        } catch { /* storage unavailable */ }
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
        setTimeout(() => {
            if (!on) context.suspend();
        }, 1200);
    }

    // No sound from a tab nobody is looking at.
    document.addEventListener('visibilitychange', () => {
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
    } catch { /* storage unavailable */ }
}
