/*
 * The sound of the surf, made in the browser from filtered noise and timed
 * to the waves that the beach (assets/js/beach/) draws.
 *
 * Each wave has its own arrival time and size (beach/waves.js, which the
 * picture shares). They drive the roar of the breaker, the rush up the sand
 * and the fizz on return.
 * Rain follows the current weather, including during a fade.
 *
 * Off until the visitor turns it on. The choice
 * is remembered. A browser only lets a page start sound after a click or
 * key press on it, so on later pages it resumes at the first one.
 */
import { local } from './storage.js';
import { surfLevels } from './beach/waves.js';
import { clock } from './beach/math.js';

export function createSurfSound({ rainLevel, onChange }) {
    const AudioContextClass = window.AudioContext || window.webkitAudioContext;
    if (!AudioContextClass) return null;
    const VOLUME = 0.5;

    let context = null;
    let master;
    let layers;
    let ticker = null;
    let fadeOut;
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
        return { frequency: filter.frequency, volume: gain.gain };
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
        layers.rumble.volume.value = 0.5;
        context.addEventListener('statechange', sync);
    }

    function tick() {
        const level = surfLevels(clock());
        const now = context.currentTime;
        layers.crash.frequency.setTargetAtTime(350 + 1700 * level.crash, now, 0.08);
        layers.crash.volume.setTargetAtTime(0.06 + 0.8 * level.crash, now, 0.08);
        layers.swash.volume.setTargetAtTime(0.45 * level.swash, now, 0.08);
        layers.fizz.volume.setTargetAtTime(0.22 * level.fizz, now, 0.1);
        // Rain: a steady patter that comes and goes with the weather.
        const rain = rainLevel();
        layers.rain.volume.setTargetAtTime(rain * (0.16 + 0.03 * Math.sin(now * 0.7)), now, 0.4);
    }

    // A suspended context has a frozen clock. Don't keep scheduling the
    // same instant 20 times a second in a hidden or autoplay-blocked tab.
    function sync() {
        const active = on && !document.hidden;
        const running = context?.state === 'running';
        if (active && running) {
            if (ticker === null) {
                tick();
                ticker = setInterval(tick, 50);
            }
        } else {
            clearInterval(ticker);
            ticker = null;
        }
        // A browser may wait for a gesture to allow playback. Keep one
        // listener until it actually starts, including after an interruption.
        if (active && !running) {
            addEventListener('click', resume, true);
            addEventListener('keydown', resume, true);
        } else {
            removeEventListener('click', resume, true);
            removeEventListener('keydown', resume, true);
        }
    }

    function resume() {
        if (!on || document.hidden) return;
        if (!context || context.state === 'closed') {
            try {
                build();
            } catch {
                // A browser can expose Web Audio but refuse a new context.
                context?.close().catch(() => {});
                context = null;
                stop();
                return;
            }
        }
        master.gain.cancelScheduledValues(context.currentTime);
        master.gain.setTargetAtTime(VOLUME, context.currentTime, 0.6);
        context.resume().catch(sync);
        sync();
    }

    function start() {
        clearTimeout(fadeOut);
        on = true;
        resume();
        if (!on) return;
        local.set('beach-sound', 'on');
        onChange(on);
    }

    function stop() {
        on = false;
        local.set('beach-sound', null);
        onChange(on);
        sync();
        if (!context) return;
        master.gain.cancelScheduledValues(context.currentTime);
        master.gain.setTargetAtTime(0, context.currentTime, 0.2);
        fadeOut = setTimeout(() => context.suspend().catch(sync), 1200);
    }

    // No sound from a tab nobody is looking at.
    document.addEventListener('visibilitychange', () => {
        if (document.hidden) {
            clearTimeout(fadeOut);
            sync();
            context?.suspend().catch(sync);
        } else {
            resume();
        }
    });

    if (local.get('beach-sound') === 'on') start();
    else onChange(false);
    return {
        toggle() {
            if (on) stop();
            else start();
        }
    };
}
