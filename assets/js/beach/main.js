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
 *   to page. On a page load the scene fades in over a small copy of the
 *   last frame (keepStill), so a reload doesn't flash the gradient.
 * - The camera turns slightly with the pointer and tilts down as the page
 *   scrolls (not in zen mode). Its angle carries over to the next page.
 * - What the paper hides isn't drawn (leaveOutPaper), which is half of a wide
 *   window and most of a phone's.
 * - It caps at 30 fps, lowers its resolution on slow devices, pauses in
 *   background tabs, and draws a single still frame when the visitor prefers
 *   reduced motion. Without WebGL 2 the CSS gradient on <html> stays visible.
 */
import * as THREE from 'three';
import { createScenePass } from './scene.js?v={{ site.time | date: "%s" }}';
import { createFoam } from './foam.js?v={{ site.time | date: "%s" }}';
import { createSpray } from './spray.js?v={{ site.time | date: "%s" }}';
import { createGulls } from './gulls.js?v={{ site.time | date: "%s" }}';
import { createPost } from './post.js?v={{ site.time | date: "%s" }}';
import { createRain } from './rain.js?v={{ site.time | date: "%s" }}';
import { hdrTarget, screenWithHole, toScene, lerp, lerp3, luma, smoothstep, halton, clock } from './util.js?v={{ site.time | date: "%s" }}';
import {
    SCENES,
    WEATHERS,
    CHOICES,
    WEATHER_CHOICES,
    BLEND_MS,
    blend,
    sceneForHour,
    weatherOfTheDay,
    weathered,
    sunDirection,
    paperLight,
    mutedInk,
    paperShadowX,
    sunSide
} from './light.js?v={{ site.time | date: "%s" }}';

function visitedBefore() {
    try {
        const seen = sessionStorage.getItem('beach-seen') === '1';
        sessionStorage.setItem('beach-seen', '1');
        return seen;
    } catch {
        return false;
    }
}

function remembered(key, choices, param) {
    const requested = new URLSearchParams(window.location.search).get(param);
    if (choices.indexOf(requested) > 0) return requested;
    try {
        const saved = localStorage.getItem(key);
        if (choices.indexOf(saved) >= 0) return saved;
    } catch { /* storage unavailable */ }
    return 'auto';
}

// Drawn in software (no GPU, a GPU the browser won't use, or a headless
// browser) the beach would freeze the page, so the gradient stays instead.
function hasGPU() {
    const gl = document.createElement('canvas').getContext('webgl2', { failIfMajorPerformanceCaveat: true });
    if (!gl) return false;
    const info = gl.getExtension('WEBGL_debug_renderer_info');
    const name = gl.getParameter(info ? info.UNMASKED_RENDERER_WEBGL : gl.RENDERER);
    gl.getExtension('WEBGL_lose_context')?.loseContext();
    return !/swiftshader|llvmpipe|software/i.test(name);
}

// ---------------------------------------------------------------- start

function start() {
    const canvas = document.querySelector('.scene');
    if (!canvas) return;

    if (!hasGPU()) {
        console.warn('Beach background disabled: WebGL 2 is unavailable or drawn in software.');
        return;
    }
    let renderer;
    try {
        renderer = new THREE.WebGLRenderer({ canvas, antialias: false, alpha: false, depth: false, stencil: false });
    } catch (error) {
        console.warn('Beach background disabled:', error.message);
        return;
    }
    THREE.ColorManagement.enabled = false;
    renderer.outputColorSpace = THREE.LinearSRGBColorSpace;
    renderer.autoClear = false;

    const reduceMotion = window.matchMedia('(prefers-reduced-motion: reduce)');

    // Uniforms shared by every pass that needs them.
    const uniforms = {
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
    let gullsAbout = 1;

    // The camera: on the sand at eye height, looking out to sea (-z in the
    // three.js scene), its vertical field of view matching a focal length of
    // 1.5 screen heights. main.js turns it with the pointer and the scroll.
    const PITCH = 0.03;                    // as in glsl/common.js: slightly down
    const FOCAL = 1.5;                     // focal length, in screen heights
    const camera = new THREE.PerspectiveCamera(2 * Math.atan(0.5 / 1.5) * 180 / Math.PI, 1, 0.1, 70000);
    camera.position.set(0, 1.7, 0);
    camera.rotation.order = 'YXZ';

    const inView = screenWithHole();     // all but what the paper hides
    const foam = createFoam(renderer, uniforms);
    const post = createPost(renderer, uniforms, inView.geometry);
    const world = new THREE.Scene();
    const sceneQuad = new THREE.Mesh(inView.geometry, createScenePass(uniforms));
    sceneQuad.frustumCulled = false;
    sceneQuad.renderOrder = -1;          // first: it lays down the depth
    const gulls = createGulls();
    const spray = createSpray(uniforms);
    const rain = createRain(uniforms);
    world.add(sceneQuad, gulls.object, spray);
    // Rain has its own layer (see rain.js), sharing the scene's depth.
    const weatherLayer = new THREE.Scene();
    weatherLayer.add(rain);
    let overlayTarget = null;

    // Light for the gulls: the sun (or moon), and the sky above with the
    // bright sea and sand below. three.js's lights divide by pi, so the
    // intensities give back the shader's own light levels.
    const sun = new THREE.DirectionalLight(0xffffff, Math.PI);
    const skyLight = new THREE.HemisphereLight(0xffffff, 0xffffff, Math.PI);
    world.add(sun, sun.target, skyLight);
    world.fog = new THREE.FogExp2(0xffffff, 0);

    // ---- light and weather

    let choice = remembered('beach-scene', CHOICES, 'scene');
    let weatherChoice = remembered('beach-weather', WEATHER_CHOICES, 'weather');
    let shown = null;
    let shownWeather = null;
    let fading = null;                   // { from, start } while the light is changing
    let weatherFading = null;

    function chosenScene() {
        if (SCENES[choice]) return SCENES[choice];
        const now = new Date();
        return sceneForHour(now.getHours() + now.getMinutes() / 60);
    }

    function chosenWeather() {
        return WEATHERS[weatherChoice] || WEATHERS[weatherOfTheDay()];
    }

    function eased(fade) {
        const k = Math.min(1, (performance.now() - fade.start) / BLEND_MS);
        return { k, e: k * k * (3 - 2 * k) };
    }

    function currentScene() {
        const target = chosenScene();
        if (!fading) return target;
        const f = eased(fading);
        const scene = blend(fading.from, target, f.e);
        if (f.k >= 1) fading = null;
        return scene;
    }

    function currentWeather() {
        const target = chosenWeather();
        if (!weatherFading) return target;
        const f = eased(weatherFading);
        const from = weatherFading.from;
        if (f.k >= 1) weatherFading = null;
        const weather = {};
        Object.keys(target).forEach((key) => {
            weather[key] = lerp(from[key], target[key], f.e);
        });
        return weather;
    }

    // The light the scene casts on the page, as variables on <html>.
    let pageLight = {};

    function applyScene() {
        shown = currentScene();
        shownWeather = currentWeather();
        const scene = weathered(shown, shownWeather);
        pageLight = {
            '--paper-light': paperLight(scene),
            '--color-muted': mutedInk(scene),
            '--paper-shadow-x': paperShadowX(scene) + 'px',
            '--sun-x': sunSide(scene).toFixed(2)
        };
        for (const [name, value] of Object.entries(pageLight)) {
            document.documentElement.style.setProperty(name, value);
        }

        const sunDir = sunDirection(scene);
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
        const ambient = lerp3(scene.horizon, scene.zenith, 0.4).map((c) => { return c * 0.5; });
        const onFoam = [0, 1, 2].map((i) => {
            return ambient[i] * 1.6 + scene.sun[i] * (0.25 + 0.5 * Math.max(sunDir[1], 0));
        });
        const foamColor = lerp3([luma(onFoam), luma(onFoam), luma(onFoam)], onFoam, 0.35).map((c) => { return c * 1.4; });
        uniforms.uLight.value.fromArray(foamColor).multiplyScalar(0.85);
        uniforms.uAmbient.value.fromArray(ambient);
        const horizonGrey = luma(scene.horizon);
        uniforms.uFogColor.value.fromArray(lerp3(scene.horizon, [horizonGrey, horizonGrey, horizonGrey], 0.5)).multiplyScalar(0.95);
        // Gulls are out by day, fewer in rain and fog.
        gullsAbout = smoothstep(0.2, 0.8, luma(shown.sun)) * (1 - 0.7 * shownWeather.rain) * (1 - 0.5 * shownWeather.fog);

        // The gulls' light and fog, matching the shader's.
        sun.color.setRGB(scene.sun[0], scene.sun[1], scene.sun[2]);
        sun.intensity = Math.PI * smoothstep(-0.03, 0.04, sunDir[1]);
        toScene(sunDir[0], sunDir[1], sunDir[2], sun.position).multiplyScalar(100);
        skyLight.color.setRGB(ambient[0] * 1.3, ambient[1] * 1.3, ambient[2] * 1.3);
        const bounce = [0, 1, 2].map((i) => { return ambient[i] * 0.7 + scene.sun[i] * 0.12 * Math.max(sunDir[1], 0); });
        skyLight.groundColor.setRGB(bounce[0], bounce[1], bounce[2]);
        const fogColor = uniforms.uFogColor.value;
        world.fog.color.setRGB(fogColor.x, fogColor.y, fogColor.z);
        // three.js's fog falls off as exp(-(density * d)^2); this matches the
        // shader's exp(-k * d) at about 40 m, where the gulls fly.
        const k = shownWeather.fog * 0.03 + shownWeather.rain * 0.006 + 0.0006;
        world.fog.density = Math.sqrt(k / 40);
    }

    function setScene(name) {
        if (CHOICES.indexOf(name) < 0 || name === choice) return;
        choice = name;
        try {
            localStorage.setItem('beach-scene', name);
        } catch { /* storage unavailable */ }
        // A ?scene= in the address would override the choice on reload.
        const url = new URL(window.location.href);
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
        } catch { /* storage unavailable */ }
        const url = new URL(window.location.href);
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
        setScene,
        weathers: WEATHER_CHOICES,
        weather: function () { return weatherChoice; },
        setWeather,
        // How hard it is raining right now, 0..1, for the sound.
        rain: function () { return shownWeather ? shownWeather.rain : 0; }
    };

    // ---- drawing

    // ---- quality

    // Three levels of quality. Phones and small machines start lower; any
    // device that can't keep up steps down a level (then lowers resolution)
    // and stays there for the rest of the visit. Nothing here needs a shader
    // recompiled, so a step down never stutters.
    const QUALITY = {
        high:   { resolution: 0.75, surfSteps: 24, spraySteps: 6, detail: 1, spray: 24000, rain: 12000, focus: true },
        medium: { resolution: 0.6,  surfSteps: 18, spraySteps: 4, detail: 1, spray: 12000, rain: 7000, focus: true },
        low:    { resolution: 0.5,  surfSteps: 12, spraySteps: 3, detail: 0, spray: 5000, rain: 3500, focus: false }
    };
    const LEVELS = ['high', 'medium', 'low'];

    function firstGuess() {
        try {
            const saved = sessionStorage.getItem('beach-quality');
            if (QUALITY[saved]) return saved;
        } catch { /* storage unavailable */ }
        const touch = window.matchMedia('(pointer: coarse)').matches;
        const cores = navigator.hardwareConcurrency || 4;
        const memory = navigator.deviceMemory || 4;
        if (touch) return cores <= 4 || memory <= 3 ? 'low' : 'medium';
        return cores <= 4 && memory <= 4 ? 'medium' : 'high';
    }

    let level = firstGuess();
    const MAX_SCALE = 1.25;
    const MIN_SCALE = 0.35;
    const MAX_WIDTH = 1600;
    let resolution = QUALITY[level].resolution;   // a fraction of CSS pixels x device pixel ratio
    let sceneTarget = null;
    let resized = true;                 // the canvas needs fitting to the window
    let started = false;                // set once the shaders are ready
    let contextLost = false;
    const look = { x: 0, y: 0, targetX: 0, targetY: 0 };

    function applyQuality() {
        const q = QUALITY[level];
        foam.setQuality(level);
        uniforms.uSurfSteps.value = q.surfSteps;
        uniforms.uSpraySteps.value = q.spraySteps;
        uniforms.uDetail.value = q.detail;
        spray.geometry.setDrawRange(0, q.spray);
        rain.geometry.setDrawRange(0, q.rain * 2);
        resolution = Math.min(resolution, q.resolution);
        try {
            sessionStorage.setItem('beach-quality', level);
        } catch { /* storage unavailable */ }
    }

    // Too slow: a level down if there is one, otherwise lower resolution.
    function stepDown() {
        const next = LEVELS[LEVELS.indexOf(level) + 1];
        if (next) {
            level = next;
            applyQuality();
        } else if (resolution > MIN_SCALE) {
            resolution = Math.max(MIN_SCALE, resolution * 0.8);
        } else {
            return;
        }
        resized = true;
    }

    // Only ever called just before drawing: a resized canvas is blank, and
    // the still would flash through it until the next frame.
    function resize() {
        resized = false;
        const dpr = window.devicePixelRatio || 1;
        const scale = Math.min(resolution * dpr, MAX_SCALE, MAX_WIDTH / window.innerWidth);
        const width = Math.max(1, Math.round(window.innerWidth * scale));
        const height = Math.max(1, Math.round(window.innerHeight * scale));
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
    const JITTER = [];
    for (let h = 1; h <= 8; h++) {
        JITTER.push([halton(h, 2) - 0.5, halton(h, 3) - 0.5]);
    }
    let frame = 0;

    // Leave what the paper hides out of the frame about to be drawn; whole
    // draws all of it. The hidden part keeps its last picture, so there is
    // always something there if the page scrolls ahead of the drawing. It
    // starts a little inside the paper's edge: at the sides for the round
    // corners and the lens blur, above and below also for scrolling.
    const TUCK_X = 8;
    const TUCK_Y = 64;
    function leaveOutPaper(whole) {
        const paper = document.querySelector('.paper');
        // (While the sheet fades, for zen mode, the beach shows through.)
        if (whole || !paper || getComputedStyle(paper.parentElement).opacity !== '1') {
            inView.leaveOut();
            return;
        }
        const box = paper.getBoundingClientRect();
        const x = (px) => { return Math.min(1, Math.max(-1, 2 * px / window.innerWidth - 1)); };
        const y = (px) => { return Math.min(1, Math.max(-1, 1 - 2 * px / window.innerHeight)); };
        const top = y(box.top + TUCK_Y);
        inView.leaveOut(x(box.left + TUCK_X), Math.min(top, y(box.bottom - TUCK_Y)), x(box.right - TUCK_X), top);
    }

    // animate: whether this is a frame of the running animation (the foam
    // moves on by dt seconds, the camera is jittered and frames accumulate),
    // or a single still.
    function draw(animate, dt) {
        if (!started || contextLost) return;
        // Everything is drawn for a still, on a new canvas, while the light
        // changes (it glows past the paper's edges) and for the copy kept
        // for a reload.
        const copyDue = !stillTaken || performance.now() - stillTaken > STILL_EVERY;
        leaveOutPaper(!animate || resized || fading || weatherFading || copyDue);
        if (resized) resize();
        const t = clock();
        uniforms.uTime.value = t;

        // The camera: turned by the pointer and scroll, jittered while animating.
        // A portrait screen sees only a narrow slice of the sea, so it turns
        // towards the sun or moon until its reflection sits in the outer third.
        const portrait = 1 - smoothstep(0.75, 1.0, camera.aspect);
        let yaw = 0;
        if (portrait > 0) {
            const toSun = uniforms.uSunDir.value;
            const azimuth = Math.atan2(toSun.x, toSun.z);
            const outerThird = Math.atan(0.6 * camera.aspect * 0.5 / FOCAL);
            yaw = portrait * Math.sign(azimuth) * Math.max(Math.abs(azimuth) - outerThird, 0);
        }
        camera.rotation.set(-(PITCH + look.y), -(look.x + yaw), 0);
        const width = uniforms.uRes.value.x;
        const height = uniforms.uRes.value.y;
        if (animate) {
            const j = JITTER[frame++ % JITTER.length];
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
        // Nearest depth where the scene isn't drawn, so nothing else is either.
        renderer.state.buffers.depth.setClear(0);
        renderer.clear(false, true, false);
        renderer.render(world, camera);
        // The rain layer: cleared to nothing, depth kept from the scene.
        renderer.setRenderTarget(overlayTarget);
        renderer.setClearColor(0x000000, 0);
        renderer.clear(true, false, false);
        if (uniforms.uRain.value > 0.001) renderer.render(weatherLayer, camera);
        post.render(sceneTarget, overlayTarget, camera, { smooth: animate, focus: QUALITY[level].focus });
        if (copyDue) takeStill();
    }

    // ---- a lost graphics context

    // Phones sometimes take the GPU back (say, after switching apps). Pause,
    // and when it is returned three.js rebuilds its resources on next use;
    // the camera's memory of past frames starts over.
    canvas.addEventListener('webglcontextlost', (event) => {
        event.preventDefault();          // tells the browser we'd like it back
        contextLost = true;
    });
    canvas.addEventListener('webglcontextrestored', () => {
        contextLost = false;
        resized = true;
        post.reset();
        draw(false, 0);
    });

    // ---- starting

    const firstVisit = !visitedBefore();

    function begin() {
        if (started) return;
        started = true;
        applyScene();
        draw(false, 0);
        canvas.classList.remove('is-compiling');
        canvas.classList.add('is-arriving');
        if (!reduceMotion.matches) startLoop();
    }

    // Keep a small copy of the latest frame and the light on the page. The
    // next page load shows them (default.html) until the beach draws again,
    // so a reload doesn't flash the plain gradient and a daylit page. The
    // copy is taken every few seconds just after a frame is drawn, the one
    // moment a WebGL canvas is sure to be readable, and stored when the page
    // is hidden.
    const STILL_WIDTH = 128;
    const STILL_EVERY = 5000;
    const still = document.createElement('canvas');
    let stillTaken = 0;
    function takeStill() {
        still.width = STILL_WIDTH;
        still.height = Math.round(STILL_WIDTH * canvas.height / canvas.width);
        const context = still.getContext('2d');
        // Softened, since it is shown enlarged, and drawn past the edges so
        // the blur doesn't fade them.
        context.imageSmoothingQuality = 'high';
        context.filter = 'blur(1px)';
        context.drawImage(canvas, -3, -3, still.width + 6, still.height + 6);
        stillTaken = performance.now();
    }
    // The still's colours, row by row, as a CSS gradient: it shows at once,
    // while the browser is still decoding the image (Safari takes a while).
    function stillBands() {
        const { width, height } = still;
        const pixels = still.getContext('2d').getImageData(0, 0, width, height).data;
        const BANDS = 16;
        const stops = [];
        for (let i = 0; i < BANDS; i++) {
            const at = (i + 0.5) / BANDS;
            const row = Math.floor(at * height) * width * 4;
            const sum = [0, 0, 0];
            for (let k = row; k < row + width * 4; k += 4) {
                sum[0] += pixels[k];
                sum[1] += pixels[k + 1];
                sum[2] += pixels[k + 2];
            }
            const [r, g, b] = sum.map((total) => Math.round(total / width));
            stops.push(`rgb(${r} ${g} ${b}) ${(at * 100).toFixed(1)}%`);
        }
        return `linear-gradient(${stops.join(', ')})`;
    }
    function keepStill() {
        if (!stillTaken) return;
        try {
            localStorage.setItem('beach-still', JSON.stringify({
                at: Date.now(),
                image: still.toDataURL('image/png'),  // a JPEG's blocks show when enlarged
                bands: stillBands(),
                light: pageLight
            }));
        } catch { /* storage unavailable or full */ }
    }
    window.addEventListener('pagehide', keepStill);
    document.addEventListener('visibilitychange', () => {
        if (document.hidden) keepStill();
    });

    window.addEventListener('resize', () => {
        resized = true;
        if (reduceMotion.matches) draw(false, 0);
    });
    setInterval(() => {
        applyScene();
        if (reduceMotion.matches) draw(false, 0);
    }, 60 * 1000);

    // Carry the camera's angle over to the next page, so it eases from there
    // instead of jumping.
    if (!reduceMotion.matches) {
        try {
            const saved = JSON.parse(sessionStorage.getItem('beach-look'));
            if (saved) {
                look.x = saved.x;
                look.y = saved.y;
            }
        } catch { /* storage unavailable */ }
        window.addEventListener('pagehide', () => {
            try {
                sessionStorage.setItem('beach-look', JSON.stringify({ x: look.x, y: look.y }));
            } catch { /* storage unavailable */ }
        });

        // Turn the camera slightly towards the pointer, as if looking through a window.
        const LOOK_YAW = 0.03;
        const LOOK_PITCH = 0.015;
        window.addEventListener('pointermove', (event) => {
            look.targetX = (event.clientX / window.innerWidth - 0.5) * LOOK_YAW;
            look.targetY = (0.5 - event.clientY / window.innerHeight) * LOOK_PITCH;
        });
    }

    // Reading down a long page tilts the view slightly down towards the sand.
    const SCROLL_PITCH = 0.035;
    function scrollPitch() {
        if (document.documentElement.classList.contains('zen')) return 0;
        const scrollable = document.documentElement.scrollHeight - window.innerHeight;
        return scrollable > 0 ? (window.scrollY / scrollable) * SCROLL_PITCH : 0;
    }

    const FRAME_INTERVAL = 1000 / 30;
    const SLOW_FRAME = 1000 / 20;
    let lastFrame = 0;
    let slowFrames = 0;

    // Reduced motion, turned on while the page is open, stops the animation
    // at once and leaves a still; turned off, it starts again.
    let running = false;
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

    reduceMotion.addEventListener('change', () => {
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
        const elapsed = now - lastFrame;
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
        const dt = lastFrame ? Math.min(elapsed, 100) / 1000 : 0;
        lastFrame = now;
        if (fading || weatherFading) applyScene();
        look.x += (look.targetX - look.x) * 0.06;
        look.y += (look.targetY - scrollPitch() - look.y) * 0.06;
        draw(true, dt);
    }

    applyQuality();
    applyScene();

    // On the first page of a visit, compile the shaders in the background
    // (the last frame or the gradient shows meanwhile) so the page never
    // freezes; later page loads find them in the browser's cache and start
    // at once.
    if (firstVisit && renderer.compileAsync) {
        canvas.classList.add('is-compiling');
        const scenes = [world, weatherLayer, foam.scene].concat(post.scenes);
        Promise.all(scenes.map((scene) => { return renderer.compileAsync(scene, camera); }))
            .then(begin, begin);
        setTimeout(begin, 6000);         // never wait longer than this
    } else {
        begin();
    }
}

start();
