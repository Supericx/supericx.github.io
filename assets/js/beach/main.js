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
 *   foam.js   builds the beach surface and carries foam between frames;
 *   scene.js  ray-traces sky, sea, surf and sand into an HDR target, with
 *             rays from the three.js camera, writing true depth;
 *   gulls.js, spray.js and rain.js draw the birds, droplets and rain into
 *             it, depth-tested against the water;
 *   post.js   is the camera: anti-aliasing over time (the camera is
 *             jittered by a fraction of a pixel each frame), depth of
 *             field, bloom and a lens streak, then three.js's ACES curve,
 *             grade, vignette and grain.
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
import { createRain } from './rain.js?v={{ site.time | date: '%s' }}';
import { hdrTarget, toScene } from './util.js?v={{ site.time | date: '%s' }}';

// ---------------------------------------------------------------- light

// Lighting presets. Colours are linear RGB; sun elevation and azimuth are in
// degrees (azimuth 0 is straight out to sea).
const SCENES = {
    night:  { el: 12, az: -22, sun: [0.11, 0.13, 0.18], zenith: [0.004, 0.008, 0.022], horizon: [0.033, 0.057, 0.105], stars: 1 },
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

// Grey ink for dates and summaries, darkened as the paper's light dims so
// it keeps at least 4.5:1 contrast (aiming at 5:1, allowing for the grain).
function mutedInk(scene) {
    var paper = [246, 241, 231];
    var light = paperLight(scene).match(/[\d.]+/g).map(Number);
    function luminance(rgb) {
        var c = rgb.map(function (v) {
            v /= 255;
            return v <= 0.04045 ? v / 12.92 : Math.pow((v + 0.055) / 1.055, 2.4);
        });
        return 0.2126 * c[0] + 0.7152 * c[1] + 0.0722 * c[2];
    }
    var lit = luminance(paper.map(function (v, i) { return v * light[i] / 255 * 0.9; }));
    var grey = [111, 106, 98];
    var ink = [43, 38, 33];
    for (var k = 0; k <= 1; k += 0.05) {
        var rgb = grey.map(function (v, i) { return Math.round(lerp(v, ink[i], k)); });
        if ((lit + 0.05) / (luminance(rgb) + 0.05) >= 5) return 'rgb(' + rgb.join(' ') + ')';
    }
    return 'rgb(' + ink.join(' ') + ')';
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

// The Halton low-discrepancy sequence: well-spread sub-pixel offsets.
function halton(index, base) {
    var result = 0;
    var f = 1;
    while (index > 0) {
        f /= base;
        result += f * (index % base);
        index = Math.floor(index / base);
    }
    return result;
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
        uFlowMap: { value: null },
        uProjectionInverse: { value: new THREE.Matrix4() },
        uCameraWorld: { value: new THREE.Matrix4() },
        uViewProjection: { value: new THREE.Matrix4() },
        uLight: { value: new THREE.Vector3() },       // on white spray
        uAmbient: { value: new THREE.Vector3() },     // the sky's light, on rain
        uFogColor: { value: new THREE.Vector3() },
        uAmount: { value: 1 },                        // of spray
        // Set by the quality level:
        uSurfSteps: { value: 24 },
        uSpraySteps: { value: 6 },
        uDetail: { value: 1 }
    };
    var gullsAbout = 1;

    // The camera: on the sand at eye height, looking out to sea (-z in the
    // three.js scene), its vertical field of view matching a focal length of
    // 1.5 screen heights. main.js turns it with the pointer and the scroll.
    var PITCH = 0.03;                    // as in glsl.js: slightly down
    var FOCAL = 1.5;                     // focal length, in screen heights
    var camera = new THREE.PerspectiveCamera(2 * Math.atan(0.5 / 1.5) * 180 / Math.PI, 1, 0.1, 70000);
    camera.position.set(0, 1.7, 0);
    camera.rotation.order = 'YXZ';

    var foam = createFoam(renderer, uniforms);
    var post = createPost(renderer, uniforms);
    var world = new THREE.Scene();
    var sceneQuad = new THREE.Mesh(
        new THREE.BufferGeometry().setAttribute('position',
            new THREE.BufferAttribute(new Float32Array([-1, -1, 0, 3, -1, 0, -1, 3, 0]), 3)),
        createScenePass(uniforms));
    sceneQuad.frustumCulled = false;
    sceneQuad.renderOrder = -1;          // first: it lays down the depth
    var gulls = createGulls();
    var spray = createSpray(uniforms);
    var rain = createRain(uniforms);
    world.add(sceneQuad, gulls.object, spray);
    // Rain has its own layer (see rain.js), sharing the scene's depth.
    var weatherLayer = new THREE.Scene();
    weatherLayer.add(rain);
    var overlayTarget = null;

    // Light for the gulls: the sun (or moon), and the sky above with the
    // bright sea and sand below. three.js's lights divide by pi, so the
    // intensities give back the shader's own light levels.
    var sun = new THREE.DirectionalLight(0xffffff, Math.PI);
    var skyLight = new THREE.HemisphereLight(0xffffff, 0xffffff, Math.PI);
    world.add(sun, sun.target, skyLight);
    world.fog = new THREE.FogExp2(0xffffff, 0);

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
        root.setProperty('--color-muted', mutedInk(scene));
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
        gullsAbout = smoothstep(0.2, 0.8, luma(shown.sun)) * (1 - 0.7 * shownWeather.rain) * (1 - 0.5 * shownWeather.fog);

        // The gulls' light and fog, matching the shader's.
        sun.color.setRGB(scene.sun[0], scene.sun[1], scene.sun[2]);
        sun.intensity = Math.PI * smoothstep(-0.03, 0.04, sunDir[1]);
        toScene(sunDir[0], sunDir[1], sunDir[2], sun.position).multiplyScalar(100);
        skyLight.color.setRGB(ambient[0] * 1.3, ambient[1] * 1.3, ambient[2] * 1.3);
        var bounce = [0, 1, 2].map(function (i) { return ambient[i] * 0.7 + scene.sun[i] * 0.12 * Math.max(sunDir[1], 0); });
        skyLight.groundColor.setRGB(bounce[0], bounce[1], bounce[2]);
        var fogColor = uniforms.uFogColor.value;
        world.fog.color.setRGB(fogColor.x, fogColor.y, fogColor.z);
        // three.js's fog falls off as exp(-(density * d)^2); this matches the
        // shader's exp(-k * d) at about 40 m, where the gulls fly.
        var k = shownWeather.fog * 0.03 + shownWeather.rain * 0.006 + 0.0006;
        world.fog.density = Math.sqrt(k / 40);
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

    // ---- quality

    // Three levels of quality. Phones and small machines start lower; any
    // device that can't keep up steps down a level (then lowers resolution)
    // and stays there for the rest of the visit. Nothing here needs a shader
    // recompiled, so a step down never stutters.
    var QUALITY = {
        high:   { resolution: 0.75, surfSteps: 24, spraySteps: 6, detail: 1, spray: 24000, rain: 12000, focus: true },
        medium: { resolution: 0.6,  surfSteps: 18, spraySteps: 4, detail: 1, spray: 12000, rain: 7000, focus: true },
        low:    { resolution: 0.5,  surfSteps: 12, spraySteps: 3, detail: 0, spray: 5000, rain: 3500, focus: false }
    };
    var LEVELS = ['high', 'medium', 'low'];

    function firstGuess() {
        try {
            var saved = sessionStorage.getItem('beach-quality');
            if (QUALITY[saved]) return saved;
        } catch (error) { /* storage unavailable */ }
        var touch = window.matchMedia('(pointer: coarse)').matches;
        var cores = navigator.hardwareConcurrency || 4;
        var memory = navigator.deviceMemory || 4;
        if (touch) return cores <= 4 || memory <= 3 ? 'low' : 'medium';
        return cores <= 4 && memory <= 4 ? 'medium' : 'high';
    }

    var level = firstGuess();
    var MAX_SCALE = 1.25;
    var MIN_SCALE = 0.35;
    var MAX_WIDTH = 1600;
    var resolution = QUALITY[level].resolution;   // a fraction of CSS pixels x device pixel ratio
    var sceneTarget = null;
    var look = { x: 0, y: 0, targetX: 0, targetY: 0 };

    function applyQuality() {
        var q = QUALITY[level];
        foam.setQuality(level);
        uniforms.uSurfSteps.value = q.surfSteps;
        uniforms.uSpraySteps.value = q.spraySteps;
        uniforms.uDetail.value = q.detail;
        spray.geometry.setDrawRange(0, q.spray);
        rain.geometry.setDrawRange(0, q.rain * 2);
        resolution = Math.min(resolution, q.resolution);
        try {
            sessionStorage.setItem('beach-quality', level);
        } catch (error) { /* storage unavailable */ }
    }

    // Too slow: a level down if there is one, otherwise lower resolution.
    function stepDown() {
        var next = LEVELS[LEVELS.indexOf(level) + 1];
        if (next) {
            level = next;
            applyQuality();
        } else if (resolution > MIN_SCALE) {
            resolution = Math.max(MIN_SCALE, resolution * 0.8);
        } else {
            return;
        }
        resize();
    }

    function resize() {
        var dpr = window.devicePixelRatio || 1;
        var scale = Math.min(resolution * dpr, MAX_SCALE, MAX_WIDTH / window.innerWidth);
        var width = Math.max(1, Math.round(window.innerWidth * scale));
        var height = Math.max(1, Math.round(window.innerHeight * scale));
        renderer.setSize(width, height, false);
        camera.aspect = width / height;
        if (sceneTarget) sceneTarget.dispose();
        if (overlayTarget) overlayTarget.dispose();
        sceneTarget = hdrTarget(width, height, true);
        overlayTarget = hdrTarget(width, height);
        overlayTarget.depthBuffer = true;
        overlayTarget.depthTexture = sceneTarget.depthTexture;
        post.resize(width, height);
        uniforms.uRes.value.set(width, height);
    }

    // Sub-pixel camera offsets for anti-aliasing: a Halton (2, 3) sequence.
    var JITTER = [];
    for (var h = 1; h <= 8; h++) {
        JITTER.push([halton(h, 2) - 0.5, halton(h, 3) - 0.5]);
    }
    var frame = 0;

    // animate: whether this is a frame of the running animation (the foam
    // moves on by dt seconds, the camera is jittered and frames accumulate),
    // or a single still.
    function draw(animate, dt) {
        if (!started || contextLost) return;
        var t = clock();
        uniforms.uTime.value = t;

        // The camera: turned by the pointer and scroll, jittered while animating.
        // A portrait screen sees only a narrow slice of the sea, so it turns
        // towards the sun or moon until its reflection sits in the outer third.
        var portrait = 1 - smoothstep(0.75, 1.0, camera.aspect);
        var yaw = 0;
        if (portrait > 0) {
            var toSun = uniforms.uSunDir.value;
            var azimuth = Math.atan2(toSun.x, toSun.z);
            var outerThird = Math.atan(0.6 * camera.aspect * 0.5 / FOCAL);
            yaw = portrait * Math.sign(azimuth) * Math.max(Math.abs(azimuth) - outerThird, 0);
        }
        camera.rotation.set(-(PITCH + look.y), -(look.x + yaw), 0);
        var width = uniforms.uRes.value.x;
        var height = uniforms.uRes.value.y;
        if (animate) {
            var j = JITTER[frame++ % JITTER.length];
            camera.setViewOffset(width, height, j[0], j[1], width, height);
        } else {
            camera.clearViewOffset();
        }
        camera.updateProjectionMatrix();
        camera.updateMatrixWorld();
        uniforms.uProjectionInverse.value.copy(camera.projectionMatrixInverse);
        uniforms.uCameraWorld.value.copy(camera.matrixWorld);
        uniforms.uViewProjection.value.multiplyMatrices(camera.projectionMatrix, camera.matrixWorldInverse);

        // A still also needs the surface geometry for the current wave.
        foam.update(animate ? dt : 0);
        gulls.update(t, gullsAbout);
        renderer.setRenderTarget(sceneTarget);
        renderer.render(world, camera);
        // The rain layer: cleared to nothing, depth kept from the scene.
        renderer.setRenderTarget(overlayTarget);
        renderer.setClearColor(0x000000, 0);
        renderer.clear(true, false, false);
        if (uniforms.uRain.value > 0.001) renderer.render(weatherLayer, camera);
        post.render(sceneTarget, overlayTarget, camera, { smooth: animate, focus: QUALITY[level].focus });
        // The glass samples this frame before WebGL discards its drawing buffer.
        canvas.dispatchEvent(new Event('beach:frame'));
    }

    // ---- a lost graphics context

    // Phones sometimes take the GPU back (say, after switching apps). Pause,
    // and when it is returned three.js rebuilds its resources on next use;
    // the camera's memory of past frames starts over.
    var contextLost = false;
    canvas.addEventListener('webglcontextlost', function (event) {
        event.preventDefault();          // tells the browser we'd like it back
        contextLost = true;
    });
    canvas.addEventListener('webglcontextrestored', function () {
        contextLost = false;
        resize();
        post.reset();
        draw(false, 0);
    });

    // ---- starting

    var started = false;
    var firstVisit = !visitedBefore();

    function begin() {
        if (started) return;
        started = true;
        applyScene();
        draw(false, 0);
        canvas.classList.remove('is-compiling');
        if (firstVisit) canvas.classList.add('is-arriving');
        if (!reduceMotion.matches) startLoop();
    }

    window.addEventListener('resize', function () {
        resize();
        if (reduceMotion.matches) draw(false, 0);
    });
    setInterval(function () {
        applyScene();
        if (reduceMotion.matches) draw(false, 0);
    }, 60 * 1000);

    // Carry the camera's angle over to the next page, so it eases from there
    // instead of jumping.
    if (!reduceMotion.matches) {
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
    }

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

    // Reduced motion, turned on while the page is open, stops the animation
    // at once and leaves a still; turned off, it starts again.
    var running = false;
    function startLoop() {
        if (running) return;
        running = true;
        lastFrame = 0;
        requestAnimationFrame(loop);
    }
    function finishTransition() {
        if (!fading && !weatherFading) return;
        fading = weatherFading = null;
        applyScene();
        draw(false, 0);
    }

    reduceMotion.addEventListener('change', function () {
        if (!started) return;
        if (reduceMotion.matches) finishTransition();
        else startLoop();
    });

    function loop(now) {
        if (reduceMotion.matches) {
            // The animation frame can observe the new preference before
            // the media query's change event. Settle the light either way.
            running = false;
            finishTransition();
            return;
        }
        requestAnimationFrame(loop);
        if (contextLost) return;
        var elapsed = now - lastFrame;
        // Two 60 Hz frames may be reported as 33.3 rather than 33.333 ms.
        // Don't hold a moving crest for an extra frame over that difference.
        if (elapsed < FRAME_INTERVAL - 0.5) return;

        // Ignore long gaps (background tab, first frame); otherwise step the
        // quality down after a run of slow frames.
        if (lastFrame && elapsed < 1000) {
            slowFrames = elapsed > SLOW_FRAME ? slowFrames + 1 : 0;
            if (slowFrames > 20) {
                slowFrames = 0;
                stepDown();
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

    applyQuality();
    applyScene();
    resize();

    // On the first page of a visit, compile the shaders in the background
    // (the gradient shows meanwhile) so the page never freezes; later pages
    // find them in the browser's cache and start at once, which keeps the
    // sea seamless from page to page.
    if (firstVisit && renderer.compileAsync) {
        canvas.classList.add('is-compiling');
        var scenes = [world, weatherLayer, foam.scene].concat(post.scenes);
        Promise.all(scenes.map(function (scene) { return renderer.compileAsync(scene, camera); }))
            .then(begin, begin);
        setTimeout(begin, 6000);         // never wait longer than this
    } else {
        begin();
    }
}

start();
