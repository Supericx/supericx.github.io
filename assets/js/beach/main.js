---
# Jekyll stamps the build into the imports below, so a browser never
# mixes modules from two versions of the site.
---
/*
 * A procedurally rendered beach for the page background, drawn with
 * three.js (vendored as assets/js/vendor/three.min.js; see CLAUDE.md).
 * There are no images or video.
 *
 * Each frame:
 *   foam.js   steps the lingering-foam simulation over the surf zone;
 *   scene.js  ray-traces sky, sea, surf and sand into an HDR target
 *             (light in rgb, distance in a);
 *   gulls.js and spray.js draw the birds and the droplets into it;
 *   post.js   is the camera: smoothing, depth of field, bloom and a lens
 *             streak, then the tone curve, grade, vignette and grain.
 *
 * - The light follows the visitor's local time, or the scene they picked
 *   (window.Beach.setScene, remembered in localStorage; ?scene=dawn|day|
 *   golden|dusk|night forces one), and changes gradually. So does the weather
 *   (window.Beach.setWeather: clear, cloudy, rain or fog; 'auto' picks one
 *   per day; ?weather= forces one). It reaches the page through
 *   --paper-light, --paper-shadow-x and --sun-x.
 * - Time follows the wall clock, so the sea carries on seamlessly from page
 *   to page; the scene fades in only on the first page of a visit.
 * - The camera turns slightly with the pointer and tilts down as the page
 *   scrolls (not in zen mode). Its angle carries over to the next page.
 * - It caps at 30 fps, lowers its resolution on slow devices, pauses in
 *   background tabs, and draws a single still frame when the visitor prefers
 *   reduced motion. Without WebGL 2 the CSS gradient on <html> stays visible.
 */
import * as THREE from 'three';
import { createScenePass } from './scene.js?v={{ site.time | date: '%s' }}';
import { createFoam } from './foam.js?v={{ site.time | date: '%s' }}';
import { createSpray } from './spray.js?v={{ site.time | date: '%s' }}';
import { createGulls } from './gulls.js?v={{ site.time | date: '%s' }}';
import { createPost } from './post.js?v={{ site.time | date: '%s' }}';
import { hdrTarget } from './util.js?v={{ site.time | date: '%s' }}';

// ---------------------------------------------------------------- light

// Lighting presets. Colours are linear RGB; sun elevation and azimuth are in
// degrees (azimuth 0 is straight out to sea).
const SCENES = {
    night:  { el: 12, az: -22, sun: [0.11, 0.13, 0.18], zenith: [0.002, 0.004, 0.012], horizon: [0.014, 0.022, 0.045], stars: 1 },
    dawn:   { el: -3, az: -25, sun: [0.45, 0.25, 0.28], zenith: [0.03, 0.05, 0.16], horizon: [0.55, 0.32, 0.32], stars: 0.2 },
    day:    { el: 50, az: -35, sun: [1.6, 1.5, 1.35], zenith: [0.05, 0.2, 0.62], horizon: [0.45, 0.62, 0.85], stars: 0 },
    golden: { el: 6, az: 22, sun: [2.2, 1.2, 0.5], zenith: [0.05, 0.14, 0.42], horizon: [0.95, 0.55, 0.25], stars: 0 },
    dusk:   { el: -4, az: 10, sun: [0.5, 0.22, 0.2], zenith: [0.025, 0.035, 0.12], horizon: [0.6, 0.25, 0.2], stars: 0.25 }
};

// Local hour -> scene, blended linearly between neighbouring keyframes.
const TIMELINE = [
    [0, 'night'], [5, 'night'], [6, 'dawn'], [7.5, 'golden'], [10, 'day'],
    [16, 'day'], [18, 'golden'], [19.3, 'dusk'], [20.5, 'night'], [24, 'night']
];

// Weather: cloud cover, rain, fog and wind, each 0..1, and how far the sky
// closes over (overcast), which dims and greys the light.
const WEATHERS = {
    clear:  { cloud: 0.5, rain: 0, fog: 0, wind: 0.3, overcast: 0 },
    cloudy: { cloud: 0.85, rain: 0, fog: 0.1, wind: 0.5, overcast: 0.65 },
    rain:   { cloud: 1, rain: 1, fog: 0.3, wind: 0.8, overcast: 1 },
    fog:    { cloud: 0.5, rain: 0, fog: 1, wind: 0.1, overcast: 0.5 }
};

const CHOICES = ['auto', 'dawn', 'day', 'golden', 'dusk', 'night'];
const WEATHER_CHOICES = ['auto', 'clear', 'cloudy', 'rain', 'fog'];
const BLEND_MS = 2500;                   // a new choice fades in like the light changing

function lerp(a, b, k) { return a + (b - a) * k; }
function lerp3(a, b, k) { return [lerp(a[0], b[0], k), lerp(a[1], b[1], k), lerp(a[2], b[2], k)]; }
function luma(c) { return 0.3 * c[0] + 0.6 * c[1] + 0.1 * c[2]; }
function smoothstep(a, b, x) {
    var k = Math.min(1, Math.max(0, (x - a) / (b - a)));
    return k * k * (3 - 2 * k);
}

function blend(a, b, k) {
    return {
        el: lerp(a.el, b.el, k),
        az: lerp(a.az, b.az, k),
        sun: lerp3(a.sun, b.sun, k),
        zenith: lerp3(a.zenith, b.zenith, k),
        horizon: lerp3(a.horizon, b.horizon, k),
        stars: lerp(a.stars, b.stars, k)
    };
}

function sceneForHour(hour) {
    for (var i = 1; i < TIMELINE.length; i++) {
        var start = TIMELINE[i - 1];
        var end = TIMELINE[i];
        if (hour <= end[0]) {
            return blend(SCENES[start[1]], SCENES[end[1]], (hour - start[0]) / (end[0] - start[0]));
        }
    }
    return SCENES.night;
}

// 'auto' gives each day its own weather, mostly fair.
function weatherOfTheDay() {
    var date = new Date();
    var seed = date.getFullYear() * 372 + date.getMonth() * 31 + date.getDate();
    var r = Math.abs(Math.sin(seed * 12.9898) * 43758.5453) % 1;
    return r < 0.55 ? 'clear' : r < 0.78 ? 'cloudy' : r < 0.9 ? 'fog' : 'rain';
}

// The light under this weather: clouds dim the sun and turn the sky grey,
// rain darkens it further, fog pales the horizon and hides the stars.
function weathered(scene, weather) {
    function grey(color) {
        var l = luma(color);
        return [l, l, l * 1.05];
    }
    function times(c, k) { return c.map(function (v) { return v * k; }); }
    var dim = 1 - 0.75 * weather.overcast - 0.1 * weather.rain;
    var darken = 1 - 0.3 * weather.rain;
    var mid = grey(lerp3(scene.horizon, scene.zenith, 0.5));
    var zenith = lerp3(scene.zenith, times(mid, 0.9), 0.75 * weather.overcast);
    var horizon = lerp3(scene.horizon, times(mid, 1.1), 0.6 * weather.overcast);
    horizon = lerp3(horizon, times(grey(horizon), 1.1), 0.4 * weather.fog);
    return {
        el: scene.el,
        az: scene.az,
        sun: times(scene.sun, dim),
        zenith: times(zenith, darken),
        horizon: times(horizon, darken),
        stars: scene.stars * Math.max(0, 1 - 0.9 * weather.overcast - 0.8 * weather.fog)
    };
}

function sunDirection(scene) {
    var el = scene.el * Math.PI / 180;
    var az = scene.az * Math.PI / 180;
    return [Math.sin(az) * Math.cos(el), Math.sin(el), Math.cos(az) * Math.cos(el)];
}

// The light falling on the paper: warm at golden hour, cool and dim at
// night. The stylesheet multiplies the paper by this colour.
function paperLight(scene) {
    var sunUp = Math.max(0, Math.sin(scene.el * Math.PI / 180));
    var light = [0, 1, 2].map(function (i) {
        return scene.sun[i] * sunUp + scene.horizon[i] * 0.6 + scene.zenith[i] * 0.4;
    });
    var peak = Math.max(light[0], light[1], light[2]);
    var brightness = 0.88 + 0.12 * Math.min(1, luma(light));
    var rgb = light.map(function (channel) {
        return Math.round(255 * brightness * lerp(1, channel / peak, 0.1));
    });
    return 'rgb(' + rgb.join(' ') + ')';
}

// Horizontal shadow offset for the paper: away from the sun or moon, and
// longer when it is low.
function paperShadowX(scene) {
    var az = scene.az * Math.PI / 180;
    var el = Math.max(scene.el, 5) * Math.PI / 180;
    return Math.round(-Math.sin(az) * Math.cos(el) / Math.sin(el + 0.35) * 10);
}

// Which side of the view the sun or moon is on: -1 left to 1 right. The
// header's glass catches the light on that side.
function sunSide(scene) {
    return Math.max(-1, Math.min(1, Math.sin(scene.az * Math.PI / 180) * 2.5));
}

// True after the first page of a visit, so later pages show the scene at
// once instead of fading it in again. Storage may be unavailable.
function visitedBefore() {
    try {
        var seen = sessionStorage.getItem('beach-seen') === '1';
        sessionStorage.setItem('beach-seen', '1');
        return seen;
    } catch (error) {
        return false;
    }
}

function remembered(key, choices, param) {
    var requested = new URLSearchParams(window.location.search).get(param);
    if (choices.indexOf(requested) > 0) return requested;
    try {
        var saved = localStorage.getItem(key);
        if (choices.indexOf(saved) >= 0) return saved;
    } catch (error) { /* storage unavailable */ }
    return 'auto';
}

// Scene time follows the wall clock, so moving between pages doesn't restart
// the waves. It wraps hourly to stay precise as a 32-bit float.
function clock() {
    return (Date.now() / 1000) % 3600;
}

// ---------------------------------------------------------------- start

function start() {
    var canvas = document.querySelector('.scene');
    if (!canvas) return;

    var renderer;
    try {
        renderer = new THREE.WebGLRenderer({ canvas: canvas, antialias: false, alpha: false, depth: false, stencil: false });
    } catch (error) {
        console.warn('Beach background disabled:', error.message);
        return;
    }
    THREE.ColorManagement.enabled = false;
    renderer.outputColorSpace = THREE.LinearSRGBColorSpace;
    renderer.autoClear = false;

    var reduceMotion = window.matchMedia('(prefers-reduced-motion: reduce)');

    // Uniforms shared by every pass that needs them.
    var uniforms = {
        uRes: { value: new THREE.Vector2(1, 1) },
        uTime: { value: clock() },
        uLook: { value: new THREE.Vector2() },
        uSunDir: { value: new THREE.Vector3() },
        uSunCol: { value: new THREE.Vector3() },
        uZenith: { value: new THREE.Vector3() },
        uHorizon: { value: new THREE.Vector3() },
        uStars: { value: 0 },
        uCloud: { value: 0 },
        uRain: { value: 0 },
        uFog: { value: 0 },
        uWind: { value: 0 },
        uFoamMap: { value: null },
        uLight: { value: new THREE.Vector3() },       // on white spray
        uAmbient: { value: new THREE.Vector3() },     // on the gulls
        uFogColor: { value: new THREE.Vector3() },
        uAmount: { value: 1 },                        // of spray
        uPresent: { value: 1 }                        // gulls about
    };

    var foam = createFoam(renderer, uniforms);
    var post = createPost(renderer, uniforms);
    var world = new THREE.Scene();
    var sceneQuad = new THREE.Mesh(
        new THREE.BufferGeometry().setAttribute('position',
            new THREE.BufferAttribute(new Float32Array([-1, -1, 0, 3, -1, 0, -1, 3, 0]), 3)),
        createScenePass(uniforms));
    sceneQuad.frustumCulled = false;
    sceneQuad.renderOrder = 0;
    var gulls = createGulls(uniforms);
    gulls.renderOrder = 1;
    var spray = createSpray(uniforms);
    spray.renderOrder = 2;
    world.add(sceneQuad, gulls, spray);
    var camera = new THREE.Camera();     // unused: every pass projects itself

    // ---- light and weather

    var choice = remembered('beach-scene', CHOICES, 'scene');
    var weatherChoice = remembered('beach-weather', WEATHER_CHOICES, 'weather');
    var shown = null;
    var shownWeather = null;
    var fading = null;                   // { from, start } while the light is changing
    var weatherFading = null;

    function chosenScene() {
        if (SCENES[choice]) return SCENES[choice];
        var now = new Date();
        return sceneForHour(now.getHours() + now.getMinutes() / 60);
    }

    function chosenWeather() {
        return WEATHERS[weatherChoice] || WEATHERS[weatherOfTheDay()];
    }

    function eased(fade) {
        var k = Math.min(1, (performance.now() - fade.start) / BLEND_MS);
        return { k: k, e: k * k * (3 - 2 * k) };
    }

    function currentScene() {
        var target = chosenScene();
        if (!fading) return target;
        var f = eased(fading);
        var scene = blend(fading.from, target, f.e);
        if (f.k >= 1) fading = null;
        return scene;
    }

    function currentWeather() {
        var target = chosenWeather();
        if (!weatherFading) return target;
        var f = eased(weatherFading);
        var from = weatherFading.from;
        if (f.k >= 1) weatherFading = null;
        var weather = {};
        Object.keys(target).forEach(function (key) {
            weather[key] = lerp(from[key], target[key], f.e);
        });
        return weather;
    }

    function applyScene() {
        shown = currentScene();
        shownWeather = currentWeather();
        var scene = weathered(shown, shownWeather);
        var root = document.documentElement.style;
        root.setProperty('--paper-light', paperLight(scene));
        root.setProperty('--paper-shadow-x', paperShadowX(scene) + 'px');
        root.setProperty('--sun-x', sunSide(scene).toFixed(2));

        var sunDir = sunDirection(scene);
        uniforms.uSunDir.value.fromArray(sunDir);
        uniforms.uSunCol.value.fromArray(scene.sun);
        uniforms.uZenith.value.fromArray(scene.zenith);
        uniforms.uHorizon.value.fromArray(scene.horizon);
        uniforms.uStars.value = scene.stars;
        uniforms.uCloud.value = shownWeather.cloud;
        uniforms.uRain.value = shownWeather.rain;
        uniforms.uFog.value = shownWeather.fog;
        uniforms.uWind.value = shownWeather.wind;

        // The same light the scene shader uses on foam, for the spray and gulls.
        var ambient = lerp3(scene.horizon, scene.zenith, 0.4).map(function (c) { return c * 0.5; });
        var onFoam = [0, 1, 2].map(function (i) {
            return ambient[i] * 1.6 + scene.sun[i] * (0.25 + 0.5 * Math.max(sunDir[1], 0));
        });
        var foamColor = lerp3([luma(onFoam), luma(onFoam), luma(onFoam)], onFoam, 0.35).map(function (c) { return c * 1.4; });
        uniforms.uLight.value.fromArray(foamColor).multiplyScalar(0.85);
        uniforms.uAmbient.value.fromArray(ambient);
        var horizonGrey = luma(scene.horizon);
        uniforms.uFogColor.value.fromArray(lerp3(scene.horizon, [horizonGrey, horizonGrey, horizonGrey], 0.5)).multiplyScalar(0.95);
        // Gulls are out by day, fewer in rain and fog.
        uniforms.uPresent.value = smoothstep(0.2, 0.8, luma(shown.sun)) * (1 - 0.7 * shownWeather.rain) * (1 - 0.5 * shownWeather.fog);
    }

    function setScene(name) {
        if (CHOICES.indexOf(name) < 0 || name === choice) return;
        choice = name;
        try {
            localStorage.setItem('beach-scene', name);
        } catch (error) { /* storage unavailable */ }
        // A ?scene= in the address would override the choice on reload.
        var url = new URL(window.location.href);
        if (url.searchParams.has('scene')) {
            url.searchParams.delete('scene');
            history.replaceState(history.state, '', url);
        }
        fading = reduceMotion.matches ? null : { from: shown, start: performance.now() };
        applyScene();
        if (reduceMotion.matches) draw(false, 0);
        document.dispatchEvent(new CustomEvent('beach:scene', { detail: name }));
    }

    function setWeather(name) {
        if (WEATHER_CHOICES.indexOf(name) < 0 || name === weatherChoice) return;
        weatherChoice = name;
        try {
            localStorage.setItem('beach-weather', name);
        } catch (error) { /* storage unavailable */ }
        var url = new URL(window.location.href);
        if (url.searchParams.has('weather')) {
            url.searchParams.delete('weather');
            history.replaceState(history.state, '', url);
        }
        weatherFading = reduceMotion.matches ? null : { from: shownWeather, start: performance.now() };
        applyScene();
        if (reduceMotion.matches) draw(false, 0);
        document.dispatchEvent(new CustomEvent('beach:weather', { detail: name }));
    }

    window.Beach = {
        choices: CHOICES,
        scene: function () { return choice; },
        setScene: setScene,
        weathers: WEATHER_CHOICES,
        weather: function () { return weatherChoice; },
        setWeather: setWeather,
        // How hard it is raining right now, 0..1, for the sound.
        rain: function () { return shownWeather ? shownWeather.rain : 0; }
    };

    // ---- drawing

    // Resolution is a fraction of CSS pixels x device pixel ratio. It starts
    // at 75% and steps down if frames come in too slowly.
    var MAX_SCALE = 1.25;
    var MIN_SCALE = 0.35;
    var MAX_WIDTH = 1600;
    var resolution = 0.75;
    var sceneTarget = null;
    var look = { x: 0, y: 0, targetX: 0, targetY: 0 };

    function resize() {
        var dpr = window.devicePixelRatio || 1;
        var scale = Math.min(resolution * dpr, MAX_SCALE, MAX_WIDTH / window.innerWidth);
        var width = Math.max(1, Math.round(window.innerWidth * scale));
        var height = Math.max(1, Math.round(window.innerHeight * scale));
        renderer.setSize(width, height, false);
        if (sceneTarget) sceneTarget.dispose();
        sceneTarget = hdrTarget(width, height);
        post.resize(width, height);
        uniforms.uRes.value.set(width, height);
    }

    // stepFoam: whether the foam simulation moves on by dt seconds.
    function draw(stepFoam, dt) {
        uniforms.uTime.value = clock();
        uniforms.uLook.value.set(look.x, look.y);
        if (stepFoam) foam.update(dt);
        uniforms.uFoamMap.value = foam.texture();
        renderer.setRenderTarget(sceneTarget);
        renderer.render(world, camera);
        post.render(sceneTarget, { smooth: stepFoam });
    }

    applyScene();
    resize();
    draw(false, 0);
    if (!visitedBefore()) canvas.classList.add('is-arriving');
    window.addEventListener('resize', function () {
        resize();
        if (reduceMotion.matches) draw(false, 0);
    });
    setInterval(function () {
        applyScene();
        if (reduceMotion.matches) draw(false, 0);
    }, 60 * 1000);

    if (reduceMotion.matches) return;

    // Carry the camera's angle over to the next page, so it eases from there
    // instead of jumping.
    try {
        var saved = JSON.parse(sessionStorage.getItem('beach-look'));
        if (saved) {
            look.x = saved.x;
            look.y = saved.y;
        }
    } catch (error) { /* storage unavailable */ }
    window.addEventListener('pagehide', function () {
        try {
            sessionStorage.setItem('beach-look', JSON.stringify({ x: look.x, y: look.y }));
        } catch (error) { /* storage unavailable */ }
    });

    // Turn the camera slightly towards the pointer, as if looking through a window.
    var LOOK_YAW = 0.03;
    var LOOK_PITCH = 0.015;
    window.addEventListener('pointermove', function (event) {
        look.targetX = (event.clientX / window.innerWidth - 0.5) * LOOK_YAW;
        look.targetY = (0.5 - event.clientY / window.innerHeight) * LOOK_PITCH;
    });

    // Reading down a long page tilts the view slightly down towards the sand.
    var SCROLL_PITCH = 0.035;
    function scrollPitch() {
        if (document.documentElement.classList.contains('zen')) return 0;
        var scrollable = document.documentElement.scrollHeight - window.innerHeight;
        return scrollable > 0 ? (window.scrollY / scrollable) * SCROLL_PITCH : 0;
    }

    var FRAME_INTERVAL = 1000 / 30;
    var SLOW_FRAME = 1000 / 20;
    var lastFrame = 0;
    var slowFrames = 0;

    function loop(now) {
        requestAnimationFrame(loop);
        var elapsed = now - lastFrame;
        if (elapsed < FRAME_INTERVAL) return;

        // Ignore long gaps (background tab, first frame); otherwise step the
        // resolution down after a run of slow frames.
        if (lastFrame && elapsed < 1000) {
            slowFrames = elapsed > SLOW_FRAME ? slowFrames + 1 : 0;
            if (slowFrames > 20 && resolution > MIN_SCALE) {
                resolution = Math.max(MIN_SCALE, resolution * 0.8);
                slowFrames = 0;
                resize();
            }
        } else {
            post.reset();                // after a gap the last frame is stale
        }
        var dt = lastFrame ? Math.min(elapsed, 100) / 1000 : 0;
        lastFrame = now;
        if (fading || weatherFading) applyScene();
        look.x += (look.targetX - look.x) * 0.06;
        look.y += (look.targetY - scrollPitch() - look.y) * 0.06;
        draw(true, dt);
    }

    requestAnimationFrame(loop);
}

start();
