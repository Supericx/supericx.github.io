/*
 * The beach works before the renderer arrives and without a GPU. The
 * still, the paper, the sound and the animated beach all follow the
 * same settings. Only a visible tab with hardware WebGL and data saving
 * turned off loads three.js.
 */
import { local } from '../storage.js';
import { paperStyle } from './paper.js';
import { createSetting } from './setting.js';
import {
    CHOICES, WEATHER_CHOICES, sceneFor, weatherFor, sceneName, weatherName,
    weathered
} from './light.js';

// Software rendering can freeze the page. Check the actual context the
// renderer will use, including support for its half-float colour targets.
function beachContext(canvas) {
    const gl = canvas.getContext('webgl2', {
        failIfMajorPerformanceCaveat: true, antialias: false, alpha: false, depth: false, stencil: false
    });
    if (!gl) return null;
    const info = gl.getExtension('WEBGL_debug_renderer_info');
    const name = gl.getParameter(info ? info.UNMASKED_RENDERER_WEBGL : gl.RENDERER);
    if (/swiftshader|llvmpipe|softpipe|software/i.test(name)
        || !(gl.getExtension('EXT_color_buffer_float') || gl.getExtension('EXT_color_buffer_half_float'))) {
        gl.getExtension('WEBGL_lose_context')?.loseContext();
        return null;
    }
    return gl;
}

function start(canvas) {
    const root = document.documentElement;
    const scene = createSetting('scene', CHOICES, sceneFor);
    const weather = createSetting('weather', WEATHER_CHOICES, weatherFor);
    const changing = () => scene.changing() || weather.changing();
    const reducedMotion = matchMedia('(prefers-reduced-motion: reduce)');
    let manualPause = local.get('beach-paused') === '1';
    let paused = manualPause || reducedMotion.matches;
    let current;
    let minute;
    let view = null;

    function sample() {
        const sceneNow = scene.now();
        const weatherNow = weather.now();
        // Fixed presets (including the long midday and night plateaus)
        // reuse their light, so a paused beach needn't redraw each minute.
        if (current && sceneNow === current.sceneNow && weatherNow === current.weatherNow) return current;
        const light = weathered(sceneNow, weatherNow);
        const pageLight = paperStyle(light);
        for (const [name, value] of Object.entries(pageLight)) {
            root.style.setProperty(name, value);
        }
        current = { sceneNow, weatherNow, light, pageLight };
        return current;
    }

    function refresh(restart = false) {
        clearTimeout(minute);
        if (!document.hidden && (scene.choice() === 'auto' || weather.choice() === 'auto')) {
            minute = setTimeout(refresh, 60000 - Date.now() % 60000);
        }
        const sky = sceneName(scene.choice());
        const clouds = weatherName(weather.choice());
        if (root.dataset.scene !== sky) root.dataset.scene = sky;
        if (root.dataset.weather !== clouds) root.dataset.weather = clouds;
        if (!view) sample();
        else if (restart) view.sync();
        else view.refresh();
    }

    function clearStill() {
        root.style.removeProperty('--still');
        root.style.removeProperty('--still-bands');
    }

    function display(ready) {
        root.classList.toggle('has-beach', ready);
        root.classList.toggle('static-beach', !ready);
        canvas.classList.toggle('is-arriving', ready);
        canvas.classList.remove('is-compiling');
        canvas.hidden = !ready;
        if (!ready) {
            clearStill();
            // A lost context can interrupt a fade. Match the static image
            // straight away, including the light on the paper and the rain.
            if (changing()) {
                scene.settle();
                weather.settle();
                sample();
            }
        }
    }

    function choose(setting, next) {
        if (!setting.choose(next, !paused && root.classList.contains('has-beach'))) return;
        clearStill();
        refresh();
    }

    function restoreSettings() {
        const params = new URLSearchParams(location.search);
        const sceneChanged = scene.restore(params);
        const weatherChanged = weather.restore(params);
        if (sceneChanged || weatherChanged) {
            clearStill();
            refresh();
        }
    }

    function pause(value) {
        if (paused === value) return;
        paused = value;
        scene.settle();
        weather.settle();
        view?.sync();
        document.dispatchEvent(new CustomEvent('beach:paused', { detail: paused }));
    }

    const controls = {
        scene: scene.choice,
        setScene: name => choose(scene, name),
        weather: weather.choice,
        setWeather: name => choose(weather, name),
        rain: () => current.weatherNow.rain,
        paused: () => paused,
        setPaused(value) {
            // Remember an explicit pause. Playing despite a request for
            // reduced motion lasts only for this page.
            manualPause = Boolean(value);
            local.set('beach-paused', manualPause ? '1' : null);
            pause(manualPause);
        }
    };
    reducedMotion.addEventListener('change', () => pause(manualPause || reducedMotion.matches));
    addEventListener('popstate', restoreSettings);
    document.addEventListener('paper:change', restoreSettings);

    refresh();
    document.addEventListener('visibilitychange', () => {
        if (document.hidden) {
            clearTimeout(minute);
            view?.sync();
        } else {
            refresh(true);
        }
    });

    // A background tab doesn't need a graphics context until it is shown.
    // Insert the preloads together so the renderer's imports arrive in parallel.
    async function loadRenderer() {
        if (document.hidden) {
            document.addEventListener('visibilitychange', loadRenderer, { once: true });
            return;
        }
        canvas.classList.add('is-compiling');
        let context;
        try {
            context = beachContext(canvas);
            if (!context) {
                display(false);
                return;
            }
            const modules = document.getElementById('beach-modules');
            if (modules) document.head.append(modules.content);
            const { createBeach } = await import('./render/main.js');
            view = createBeach(canvas, context, { sample, changing, paused: controls.paused, display });
        } catch (error) {
            display(false);
            context?.getExtension('WEBGL_lose_context')?.loseContext();
            console.warn('Using a static beach:', error.message);
        }
    }

    // The pause button lives in a popover. If we already know the beach
    // must stay still, show the image even when animation frames are suspended.
    if (navigator.connection?.saveData || !('showPopover' in HTMLElement.prototype)) {
        display(false);
    } else {
        requestAnimationFrame(loadRenderer);
    }
    return controls;
}

export const beach = start(document.querySelector('canvas.scene'));
